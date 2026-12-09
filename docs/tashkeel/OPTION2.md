# Option 2: subtractive tashkeel candidate

Offline only. Nothing was written to production and no paid call was made. Script: `scripts/tashkeel-subtractive.py`. Tests: `scripts/tests/test_tashkeel_subtractive.py`. Output: `/private/tmp/pba-tashkeel-option2/` (`option2.jsonl`, `changed-ids.txt`, `skeleton-mismatch-ids.txt`, `stats.json`).

## What it does

It starts from the production text and never adds a mark except a mark the human source has on that letter.

1. Align production and source `content` on the letter skeleton. If they differ the poem is left unchanged (23 poems, listed in `skeleton-mismatch-ids.txt`).
2. Where the source marked a letter and production differs, take the source's marks. Fathatan on a final alef and on the letter before it count as equal.
3. On letters the source left bare, delete only impossible marks:
   - shadda or non-fathatan tanween on ا/ى;
   - tanween on a non-final letter;
   - any mark on a medial bare alef (the linter's own definition);
   - stacked or duplicated vowels (all vowels dropped, nothing guessed);
   - shadda on function words (the linter's list plus على قد من عن في ما لا بل أو);
   - damma or fatha before a word-final ي that carries tanween or a bare shadda, and the marks on that ي (possessive; needs 4+ letters or a known possessive form);
   - marks on unattached or non-Arabic characters.
4. One contradiction rule: if production geminates a letter the source marks without shadda, or leaves bare between two source-marked letters, production analysed a different word (تَحُتَّ for تَحتَ). The shadda goes and so do production's other vowels on source-bare letters of that word. Sukun is kept.

Letters, spaces, line breaks and asterisks are asserted identical to production for every poem.

## Numbers (4,734 served poems)

| Measure | Value |
| --- | ---: |
| Poems changed | 1,533 |
| Skeleton mismatch, left unchanged | 23 |
| Letters restored from the source | 20,812 |
| Letters with marks deleted | 6,573 |

Changes per changed poem (restored plus deleted letters): median 11, p90 28, max 131. 395 poems have 5 or fewer, 855 have 6 to 20, 283 have more than 20.

Deletions by rule (letters):

| Rule | Count |
| --- | ---: |
| Other vowels in a contradicted-gemination word | 3,245 |
| Function-word shadda | 842 |
| Medial alef mark | 664 |
| Stacked marks | 655 |
| Shadda contradicted on a bare letter | 589 |
| Non-final tanween | 211 |
| Possessive ya (vowel and ya marks) | 173 each |
| Long-vowel shadda or tanween | 47 |
| Unattached mark | 15 |

## Linter, production against option 2

| Rule | Production hits (poems) | Option 2 hits (poems) |
| --- | ---: | ---: |
| stacked_marks | 860 (567) | 20 (15) |
| function_word_shadda | 369 (285) | 16 (10) |
| medial_alef_mark | 300 (250) | 48 (47) |
| long_vowel_shadda_or_tanween | 103 (96) | 66 (63) |
| possessive_ending | 15 (13) | 0 |
| unattached_mark | 15 (9) | 0 |
| Poems with any finding | 928 | 119 |

Every remaining finding is either on a letter the source itself marked (105 poems; the source is human, so these are kept: for example source إِلَّاَّ, مَعْنَاُه) or in one of the 23 skeleton-mismatch poems left unchanged (14 poems). I stripped the source-marked letters from the output and re-linted: zero findings in the aligned poems.

## Overlap with Codex's changed set

Option 2 changes 1,533 poems and Codex's baseline merge changes 1,524. 1,492 poems are in both, 41 only in option 2, and 32 only in the merge. The merge also adds marks, which this candidate never does.

## Benchmark (read-only use of `evaluate-tashkeel.py`)

Run with the served export, `merged.jsonl` as baseline, the frozen manifest, and the 31 diagnostic annotations in `benchmark-annotations.jsonl`. The sealed holdout has no annotations, so the gate is not measured.

| Served to option 2 | Fixed | Regressed | Retained | Unresolved |
| --- | ---: | ---: | ---: | ---: |
| Diagnostic annotations (31) | 5 | 0 | 15 | 11 |

The 5 fixes are the stacked-mark positives. The 15 retained are all 15 controls. The 11 unresolved are the 5 possessive positives and 6 temporal قَبْلَ/بَعْدَ positives, which a subtractive pass does not add. Poem 19488 is flagged `unverified_change`: the source's own يمانيُّ replaces production's يَمَانِيٌّ on the final ya, a source-driven case-ending change that the control lists as neither accepted nor rejected. The baseline merge scores 6 fixed on the same annotations.

## Poem 5499, production against option 2

| Production | Option 2 |
| --- | --- |
| قُلْ لِأُمِّ الْبُنَّيْنِ إِن حَانَ مَوْتُيٌّ | قُلْ لِأُمِّ الْبنَيْنِ إِن حَانَ مَوْتي |
| تَبْكِنِي لِلنِّزَالِ تَحُتَّ الْعَجَاجِ | تَبْكِنِي لِلنِّزَالِ تَحتَ الْعَجَاجِ |
| وَلِلَبْسَ الدِّلاَص يَغْشَى ثِيَابُيٌّ | وَلِلَبْسَ الدِّلاَص يَغْشَى ثِيَابي |
| فَوَّقَهَا بَيْضَةٌ كَضَوْءِ السِّرَاجِ | فَوقَها بَيْضَةٌ كَضَوْءِ السِّرَاجِ |
| وَلِرَفْعِي عَلَى الرَّبَاوَةِ نَارَيٌّ | وَلِرَفْعِي عَلَى الرَّبَاوَةِ نَاري |
| عَلَمًا لِلْمُضِلِّ وَاللَّيْلُ دَاجِ | عَلَمًا لِلْمُضِلِّ وَاللَّيْلُ دَاجِ |
| وَلِكَرِّي الْكُمَيْتَ فِي حَوَمةش الَ | وَلِكَرِّي الْكُمَيْتَ فِي حَوَمةش الَ |
| مَوْتِ مَكَاِنَا أَقَلُّهُمْ فيهِ نَاجِ | مَوْتِ مَكَانًا أَقَلُّهُمْ فيهِ نَاجِ |

What it cannot do: the source leaves ب bare in البنَينِ, so the wrong production damma is deleted but the right fatha is not added (الْبنَيْنِ, not الْبَنِينِ). The stray ش and the odd الَ are not touched. Possessive endings stay unvowelled where the source has them bare (مَوْتي, not مَوْتِي), because adding is out of scope.

## Eight seeded changed lines (seed 2026, other poems)

| Poem | Production | Option 2 |
| --- | --- | --- |
| 75058 | وَقَّعَ اِلْقَنَا وَنَضَّتْ عَنهُنَّ أَلْبَادَ | وَقعُ اِلْقَنَا وَنَضَتْ عَنهُنَّ أَلْبَادُ |
| 77541 | وَكَلَّفَنِي مَا لَا يُطِيقُ مِن الْحُبِّ | وَكَلَّفَنِي مَا لَا يُطِيقُ مِنَ الْحُبِّ |
| 71254 | أَوَ مَا تَرَى الْجَوْزَاءَ كَيَّفَ تَعَرَّضَتْ | أَوَ مَا تَرَى الْجَوْزَاءَ كَيفَ تَعَرَّضَتْ |
| 55018 | مَا لِلنِّسَاءِ سِوى الْقُبُورِ حُصُونُ | مَا لِلنِساءِ سِوى الْقُبُورِ حُصُونُ |
| 56491 | إِن لَمَّ يَزُرْهَا بِالنَّهَارِ سَرَى لَهَا | إِن لَمَ يَزُرْهَا بِالنَهارِ سَرَى لَهَا |
| 66583 | لَمَّ يَظْفَرْ التَّشْبِيهُ مِنْكَ بِطَائِلٍ | لَمَ يَظْفَرِ التَشْبيهُ مِنْكَ بِطَائِلٍ |
| 27236 | وَلَكِنَ تُحَسِّنُ أَخْلَاَقَهُ | وَلَكِنَ تُحَسِّنُ أَخْلَاقَهُ |
| 6838 | طَلَبْتُ الْمُسْتَقَرَّ بِكُلِّ أَرَضٍّ | طَلَبْتُ الْمُسْتَقَرَّ بِكُلِّ أَرضٍ |

Several lines show the cost of obeying the source: it often omits shadda (النِّسَاءِ becomes النِساءِ, النَّهَارِ becomes النَهارِ) where the source writes none and production had a correct one. The shadda is lost because the source marked the letter without it, not because the pass judged it wrong. Whether that is acceptable for recitation is a decision for the user.

## Judgment calls

- ثُمَّ is not in the shadda-deletion list (its shadda is real). مَنَّ, عَنَّ and قَدَّ are kept when the first letter has fatha.
- A kasra before a final ي with tanween is treated as a real nisba and left alone, even for words like قلبي. Only damma or fatha triggers the possessive rule.
- Rule 4 (contradicted gemination) goes beyond the plain brief. It is what turns تَحُتَّ into تَحتَ and فَوَّقَهَا into فَوقَها, and it accounts for about half the deleted letters.
- و with shadda or tanween is never deleted on its own (عَدُوٌّ, قُوَّةٌ).
