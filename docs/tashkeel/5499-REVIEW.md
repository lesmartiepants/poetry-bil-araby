# Poem 5499 recitation review

عَدِيّ بن زيد العبادي’s poem has four bayts in بحر الخفيف. The rāwī is jīm in the second half of each bayt. The long ī in the first-half endings مَوْتِي، ثِيَابِي، نَارِي is the first-person suffix. The production copy incorrectly gives those endings shadda and tanwīn. The automatic candidate restores the possessive endings and keeps the available source marks. Several words still need explicit addition or review of marks before they can serve as the approved reading.

## Candidate readings

**Corrected readings for listening and editorial review**

- الْبَنِينِ after لِأُمِّ.
- مَوْتِي، ثِيَابِي، نَارِي in their respective half-lines.
- تَحْتَ الْعَجَاجِ and فَوْقَهَا.
- وَلِلِبْسِ الدِّلَاصِ. The published reading supplies kasra after the preposition and on الدِّلَاصِ.
- مَكَانًا. The source places fathatan on the support alef, an equivalent spelling.
- فِي حَوْمَةِ الْمَوْتِ. Removing the extra ش in production’s حَوَمةش requires editorial approval.

The published edition divides الْمَوْتِ across the two half-lines. This is intentional تدوير. Preserve the half-line boundary in the reader and speak the intact word. Before publishing, confirm an audible boundary within the spoken word for mapping the cues to both displayed fragments. The cue validator requires strictly increasing line starts, so the two fragments need distinct time positions. The [published edition](https://poetry.dct.gov.ae/poems/20998-%D9%82%D9%84-%D9%84%D8%A3%D9%85-%D8%A7%D9%84%D8%A8%D9%86%D9%8A%D9%86-%D8%A5%D9%86-%D8%AD%D8%A7%D9%86-%D9%85%D9%88%D8%AA%D9%8A) shows the split.

## Independent model spot checks

Two independent `gemini-3.1-pro-preview` calls agreed on the three possessive endings, تَحْتَ، فَوْقَهَا، مَكَانًا، حَوْمَةِ, the extraneous ش, and continuing pronunciation through الْمَوْتِ. They also agreed that the production vowel on the sīn in وَلِلَبْسَ is wrong. The diagnostic call proposed لُبْس and contradicted itself on the final case in الْبَنِينِ. The candidate audit accepted the published وَلِلِبْسِ and الْبَنِينِ but was uncertain about the meter. The published edition and the scansion support the candidate forms and بحر الخفيف. Treat this result as corroboration for specific readings. Retain the open source decision and full audio check.

A third Gemini Pro call correctly distinguished the three possessive and nisba controls, including the same letters in possessive قَلْبِي and nisba قَلْبِيٌّ. Its own scansion of the middle foot was consistent with الخفيف despite its proposed meter label.

## First Orus comparison

The existing delivery measured 26.71 seconds. Both candidate takes passed the production completion and duration gates. The shorter one measured 25.18 seconds. In a blinded audio comparison, Gemini heard continuous الْمَوْتِ in the revised take and a break in the existing take. It also heard the revised الْبَنِينِ and مَوْتِي. The revised ending was quiet by measured level, with less than 0.20 seconds of trailing silence below −35 dBFS. It still needs the human listen and cue validation before it can count toward production approval. These samples were staged locally.

The local FastConformer run validated all eight display lines and returned zero null word cues on the revised delivery. It placed the two displayed fragments of الْمَوْتِ at 21.44 s and 21.52 s. The display hash includes the tatweel on both sides of the written boundary. The audio sample uses the uninterrupted word.
