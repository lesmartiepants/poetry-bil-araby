# Linguistic annotations for the first tashkeel rules

The [development and diagnostic fixtures](benchmark-annotations.jsonl) contain 63 annotated tokens from the frozen served corpus. A separate set contains 39 tokens from 24 poems in the 60-poem random sample. The random annotations were prepared independently of rule changes. Keep their IDs and accepted readings sealed until the evaluator, fixtures, and first rule are frozen.

| Family | Development errors / controls | Diagnostic errors / controls | Random holdout errors / controls |
| --- | ---: | ---: | ---: |
| Stacked marks | 5 / 5 | 5 / 5 | 9 / 6 |
| Possessive yāʾ and legitimate gemination | 6 / 5 | 5 / 5 | 11 / 6 |
| Temporal قَبْل and بَعْد | 5 / 6 | 6 / 5 | 2 / 5 |

Counts refer to annotated tokens. Multiple tokens can come from the same poem. The targeted diagnostic examples test narrower linguistic behaviors. The annotated subset of the random sample supports a limited spot check for those behaviors. Its six yāʾ controls include one genuine nisba and five other valid final geminations. The two random temporal errors give limited evidence about that rule's coverage.

## Evidence and disposition

- **Stacked marks.** Two incompatible vowels on one consonant are structural evidence. Choose the reading from the source and grammatical context. For example, قَدْ before a perfect verb requires sukūn. The noun قَدٍّ means stature and keeps shadda with kasratayn. Merely clearing a corrupt stack can still leave the intended pronunciation unresolved.
- **Possessive yāʾ.** In 5499 the parallel endings مَوْتِي، ثِيَابِي، نَارِي are possessives with a long ī sound. The [poem review](5499-REVIEW.md) records the published reading and the recitation comparison. Context establishes the other positives, including the construct سِرُّ قَلْبِي. The controls protect actual nisba adjectives and legitimate final gemination in forms such as عَلَيَّ and بِكَفَّيَّ.
- **Temporal adverbs.** The immediately following genitive noun or demonstrative supports قَبْل or بَعْد. The source distinguishes these from verbal قَبِلَ and بَعُدَ, agency expressed by مِن قِبَلِ, and the noun بُعْد. The diagnostic examples with incomplete source evidence carry an editorial-review disposition. They measure remaining coverage even when the narrow rule correctly abstains.

Each row identifies the poem, one-based line and Arabic token, source and served form, witness line, accepted and rejected spellings, and a short rationale. The accepted list contains only the spelling variants vetted for that position. A different output needs adjudication. The dispositions mark a candidate for review, an editorial decision, or a control to preserve. Freeze the annotations before grading. Use these contextual readings and the published witness as evidence. Model suggestions can surface cases for inspection.
