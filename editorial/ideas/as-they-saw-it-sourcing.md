# As They Saw It — corpus sourcing (steps 1–4)

Companion to [as-they-saw-it.md](as-they-saw-it.md). This follows the [editorial AGENTS.md](../AGENTS.md) "Fill a card's corpus gaps" steps 1–4 for every row marked **source** or **partly**, plus extra candidates. **Step 5 (import) has not been done.** No database writes were made, and the production database was not queried (read access was not granted).

Checked 2026-11-29.

## How IDs were resolved

- **Source edition:** the Qafiyah dump `0003_02_05_2025` (84,330 poems), matched with vowel marks and tatweel stripped and alef forms unified.
- **The app keeps the dump's IDs for original Qafiyah rows.** For example, 57704, 52644 and 41998 are the same poem in both. IDs in the 85000+ range are later app additions or re-imports. For example, the baker is 40570 in the dump but 86112 / 85487 in the app.
- **Confirming app records:** each dump ID was checked against `GET /api/poems/{id}`, which skips the serving filters, and its opening line was compared.
  - **in app ✓** = same poem, same ID.
  - **in app, hidden** = present but long, so the serving filters (24 lines max, quality ≥ 75) keep it out of discovery.
  - **import** = 404 in the app, so it needs step 5.
- **Line numbers** below are app/dump lines, one per hemistich (`*`-separated). Two lines make one verse.
- **Qafiyah API slugs:** the API returned 403 to scripted requests, so upstream references use the dump ID and its UUID slug instead.

## A. The Street at Dawn

| Poem                                                    | Status                 | Edition                  | Size     | Notes                                                                                                                                                                              |
| ------------------------------------------------------- | ---------------------- | ------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ibn al-Rumi, the zalabiya seller · ومستقر على كرسيه تعب | **import**             | dump 41157 (`52ed6aad…`) | 8 lines  | Line 3 is "رأيته سحراً يقلي زلابيةً" ("I saw him at dawn frying zalabiya"). Short and complete: a strong Tonight candidate.                                                        |
| Ibn al-Rumi, _The Swift Baker_                          | in app ✓ 86112 / 85487 | dump 40570               | 6 lines  | The app has two copies; dump 40570 is not in the app under its own ID. Keep 86112.                                                                                                 |
| Extra: Kushajim, the lunch basket · متى تنشط للأكل      | **import**             | dump 75701               | 52 lines | "When do you feel like eating? The basket is ready; the cook decorated it." A food invitation. Suggest an excerpt of lines 1–16. 43 Kushajim poems are served, but this isn't one. |

## B. Still Standing

| Poem                                                                      | Status                          | Edition                                     | Size      | Notes                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Al-Buhturi, the Sīniyya on the Arch of Ctesiphon · صنت نفسي عما يدنس نفسي | **in app, hidden** 52644        | dump 52644                                  | 112 lines | The app title is _Self-Respect and Wandering Days_, with no English. **Excerpt lines 43–56:** the Antioch battle mural, Anushirvan marshalling the ranks. Read on to confirm where the "I want to touch them" lines end. Needs a translation. |
| Ibn Zamrak, "I raised my sky's arch" · رفعت قوس سمائي                     | **import**                      | dump 73946                                  | 10 lines  | The building speaks in the first person ("my inscriptions", "my palace", water ewers). This is typical of Alhambra wall poems. **Check against the published Alhambra inscription corpus** before claiming it is carved there.                |
| Ibn Zamrak, "For al-Ghani bi-llah, a palace" · للغني بالله قصر            | **import**                      | dump 73962                                  | 6 lines   | Names Muhammad V (al-Ghani bi-llah), with a prayer niche and a ewer that "recites". Likely a niche inscription. Verify as above.                                                                                                              |
| Ibn Zamrak, "Whose is this red dome?" · لمن قبة حمراء                     | **import**                      | dump 73847                                  | 14 lines  | "Red" (ḥamrāʾ) may point at the Alhambra itself. Unverified.                                                                                                                                                                                  |
| Ibn Zamrak, Hall of the Two Sisters                                       | **not found as an inscription** | possibly dump 73965 (302 lines, same rhyme) | —         | The inscription's incipit "أنا الروض قد أصبحت بالحسن حاليا" is not in the dump. 73965 shares its rhyme and may be the source qasida. Compare it with the inscription text.                                                                    |
| Extra: Ahmad Shawqi, the Sphinx · أبا الهول طال عليك العصر                | **import**                      | dump 81393                                  | 178 lines | A poet talking to the Sphinx at Giza. Excerpt lines 1–10. Shawqi (d. 1932) is public domain.                                                                                                                                                  |
| Extra: Ahmad Shawqi, the Andalusiyya · يا نائح الطلح                      | **import**                      | dump 81472                                  | 166 lines | Written in exile in Spain, it answers Ibn Zaydun's Nuniyya. Excerpt needed. Also fits E.                                                                                                                                                      |

## C. They Were Just People

| Poem                                                                                           | Status                   | Edition    | Size     | Notes                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | ------------------------ | ---------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Al-Hutay'a, the selfie roast · أبت شفتاي اليوم إلا تكلما                                       | **import**               | dump 75173 | 4 lines  | Confirmed. Lines 3–4 are "أرى لي وجهاً شوّه الله خلقه / فقبّح من وجه وقبّح حامله". Complete as is. The top Tonight pick once imported.                                                                  |
| Umar ibn Abi Rabi'a, the three sisters · هيج القلب مغان وصير                                   | **in app, hidden** 79736 | dump 79736 | 32 lines | App title _Recalling Blooming Meadows_, with no English. **Excerpt lines 21–24:** the older, middle and younger sister ("…and can the moon be hidden?"). Attribution of these lines is debated; say so. |
| Al-Ma'arri, the prisons · أراني في الثلاثة من سجوني                                            | **import**               | dump 57434 | 4 lines  | **Correction for the backlog: it's _three_ prisons, not two:** losing his sight, staying in his house, and his soul in his body. Complete as is.                                                        |
| Wallada, the slogan T-shirt                                                                    | in app ✓ 86612           | —          | 4 lines  | No change.                                                                                                                                                                                              |
| Extra: Wallada roasting Ibn Zaydun · إن ابن زيدون على فضله                                     | **import**               | dump 80768 | 4 lines  | "He glares at me whenever I come by, as if I'd come to castrate Ali." Petty and very funny; ex-lovers trading shots.                                                                                    |
| Extra: Abu Dulama roasting himself · ألا أبلغ لديك أبا دلامه                                   | **import**               | dump 3170  | 8 lines  | "With his turban on, a monkey; with it off, a pig." Tradition says he roasted himself when the caliph made him satirize someone in the room. Pairs with al-Hutay'a.                                     |
| Extra: Abu Nuwas, "what harm if he sat down?" · قل لمن يبكي على رسم درس                        | **import**               | dump 45678 | 8 lines  | Mocks the ruin-weeping opening: tell the man standing and crying at a ruin he could at least sit down. A good bridge from _At the Ruins, We Begin_.                                                     |
| Extra: Abu al-Shamaqmaq, the mice moved out · ولقد قلت حين أقفر بيتي                           | **import**               | dump 42517 | 24 lines | His house is so empty that the mice left for the governor's palace. Companions: 42514 "نزل الفأر ببيتي" (the mice move in), 42483 "أخذ الفأر برجلي" (a mouse grabs his leg). Broke-renter humour.       |
| Extra: al-Mutanabbi, the fever · وزائرتي كأن بها حياء                                          | **import**               | dump 27139 | 84 lines | 404 in the app, and not among his 151 served poems. **Import an excerpt: lines 41–56.** The fever as a shy visitor who only comes at night and sleeps in his bones.                                     |
| Extra: Bashshar ibn Burd, "the ear falls in love before the eye" · يا قوم أذني لبعض الحي عاشقة | **import**               | dump 63123 | 6 lines  | Bashshar was blind from birth: falling for a voice. Reads like a crush on someone you've only heard.                                                                                                    |

## D. Small Hands

| Poem                                                                              | Status                     | Edition     | Size     | Notes                                                                                                                                                                                              |
| --------------------------------------------------------------------------------- | -------------------------- | ----------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hittan ibn al-Mu'alla · أكبادنا تمشي على الأرض                                    | **not found**              | —           | —        | Not in the dump or the app. The standard source is Abu Tammam's _al-Ḥamāsa_. Needs a print edition and an import.                                                                                  |
| Ibn al-Rumi, elegy for his middle son · بكاؤكما يشفي وإن كان لا يجدي              | **in app, hidden** 40978   | dump 40978  | 82 lines | App title _The Heart of the Necklace_ (رثاء الابن الأوسط), with no English. **Excerpt lines 1–20:** death "chose the middle one of my boys, the centre bead of the necklace". Needs a translation. |
| Nizar Qabbani, elegy for Tawfiq · إلى الأمير الدمشقي توفيق قباني                  | **not found**              | —           | —        | Not in the dump; none of the 17 served Qabbani poems. **In copyright** (Qabbani d. 1998), so it needs permission from the estate or publisher.                                                     |
| Al-Sayyab, _The Moon's Touch_                                                     | in app ✓ 86339             | not in dump | —        | No change. Al-Sayyab (d. 1964) is in copyright in most jurisdictions; check the permission note.                                                                                                   |
| Extra: al-Mu'tamid in Aghmat, his daughters on Eid · فيما مضى كنت بالأعياد مسرورا | **in app ✓** 57704         | dump 57704  | 16 lines | Served, with English. A deposed king in prison watches his daughters arrive barefoot and in rags for Eid.                                                                                          |
| Extra: Abu Firas, the dove · أقول وقد ناحت بقربي حمامة                            | **in app ✓** 85820 / 85968 | dump 44792  | 14 lines | Written as a prisoner of war: "Neighbour, do you know how I feel?" Two app copies; dedupe. Fits D only loosely, and better as Tonight.                                                             |
| Extra: tarqis (baby-dandling songs), Abu Hamza's wife · ما لأبي حمزة لا يأتينا    | **not found**              | —           | —        | Not in the dump. Sources: al-Jahiz and adab anthologies. A mother sings to her baby daughter, angry that her husband sulks because she didn't have sons. Needs a print edition.                    |

## E. Homesick in a New Country

| Poem                                                                         | Status                   | Edition     | Size      | Notes                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------- | ------------------------ | ----------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ibn Zurayq al-Baghdadi · لا تعذليه فإن العذل يولعه                           | **import**               | dump 68102  | 78 lines  | Not in the app. **Excerpt lines 29–40:** "I left a moon in Baghdad, in al-Karkh…" and the farewell where she clung to him. The pillow story is legend; label it.                                                                                                                |
| The New York poets: Iliya Abu Madi, _The Talismans_ · الطلاسم                | **in app, hidden** 82417 | dump 82417  | 284 lines | Has English. "I came, I don't know from where, but I came." Not an emigration poem as such, but the classic voice of the New York circle. **Excerpt lines 1–12.** Abu Madi (d. 1957) is out of copyright under life+50 and enters public domain under life+70 in 2028; confirm. |
| The New York poets: Gibran, _The Processions_ · المواكب ("أعطني الناي وغنّ") | **import**               | dump 83269  | 360 lines | Not in the app. The dump text opens "الخير في الناس مصنوع"; "أعطني الناي وغنّ" is the refrain inside. Famous through Fairuz's song. **Clean the `&nbsp;` HTML artifacts** in the dump text. Excerpt one refrain section. Gibran (d. 1931) is public domain.                     |
| The New York poets: Mikhail Naimy, "My Brother" · أخي                        | **not found**            | —           | —         | Not in the dump. **In copyright** (Naimy d. 1988).                                                                                                                                                                                                                              |
| Darwish, _To My Mother_                                                      | in app ✓ 85954           | not in dump | —         | Already Tonight night 2. **In copyright** (Darwish d. 2008); check the existing permission.                                                                                                                                                                                     |
| Extra: Ibn Zaydun, the Nuniyya · أضحى التنائي بديلاً من تدانينا              | **in app, hidden** 41998 | dump 41998  | 102 lines | Has English. Distance from Córdoba and from Wallada. Excerpt lines 1–12. It links to Wallada in C and Shawqi in B.                                                                                                                                                              |

## Leftovers (no collection yet)

| Poem                                                                    | Status     | Edition                | Notes                                                                                                                                              |
| ----------------------------------------------------------------------- | ---------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ibn al-'Allaf, elegy for his cat · يا هر فارقتنا ولم تعد                | **import** | dump 16924 (114 lines) | "You were like a child to us." Pet grief; a possible Tonight pick or a future collection. Excerpt lines 1–12.                                      |
| Ibn al-Mu'tazz, the crescent as a silver boat · أهلا بفطر قد أنال هلاله | **import** | dump 66495 (4 lines)   | The Eid crescent as "a silver boat weighed down with a cargo of ambergris". An image anyone can check tonight. Strong for Tonight on an Eid night. |

## Summary

- **Already in the app (only needs an excerpt and/or translation, no import):** 52644, 79736, 40978, 82417, 41998, plus 57704, 85820 and 86612 as served.
- **Needs step 5 import from the dump:** 41157, 75701, 73946, 73962, 73847, 81393, 81472, 75173, 57434, 80768, 3170, 45678, 42517 (+42514, 42483), 27139 (excerpt), 63123, 68102 (excerpt), 83269, 16924, 66495.
- **Not in any source checked (needs a print edition):** Hittan ibn al-Mu'alla, Qabbani's elegy for Tawfiq, Naimy's "My Brother", the tarqis / Abu Hamza's wife verses, and the Two Sisters inscription text.
- **Copyright check needed:** Qabbani, Darwish, Naimy and al-Sayyab (in copyright); Abu Madi (borderline). Gibran and Shawqi are public domain.

## Import results (applied 2026-11-29)

Applied to the shared database in one transaction ([supabase/seed/as-they-saw-it-import.sql](../../supabase/seed/as-they-saw-it-import.sql)), after a rollback dry run. Every row was read back through `GET /api/poems/{id}`: Arabic and English line counts match, each excerpt is an exact slice of its full work in both languages, and `/api/v2/poems/{id}` returns the right `fullPoemId`.

- **Full works** keep their Qafiyah dump IDs with `source_dataset = 'original'`. Gibran's text was cleaned of `&nbsp;` artifacts and blank lines (360 → 284 lines), so excerpt line numbers use the cleaned text.
- **Excerpts** are new `editorial` rows 89750–89760, titled **(Excerpt) / (مقتطف)**, with a null quality score and `full_poem_id` set. Abu Madi already had excerpt 89748 (lines 1–12 of 82417), so it was reused.
- **New poet:** Ibn al-ʿAllaf (ID 2757, Abbasid, d. 930).
- **Translations are draft machine translations** (gemini-3.7-flash with the app's own insight prompt, one English line per Arabic line), pending editorial review. The same goes for the Depth and Author notes. Categories and scores use gemini-3.6-flash with the corpus's v4-rubric and scoring prompts.
- **Not imported:** the two other Abu al-Shamaqmaq mice poems (42514, 42483). Only the "mice moved out" poem (42517) was taken.
- Short full works with a score of 75 or more (for example the zalabiya seller and al-Hutay'a) now also appear in ordinary discovery.

| ID    | Title                                         | Lines | Status                              |
| ----- | --------------------------------------------- | ----- | ----------------------------------- |
| 41157 | The Zalabiya Seller at Dawn                   | 8     | ✓ imported (dump ID kept), score 80 |
| 75701 | The Banquet of Exquisite Delights             | 52    | ✓ imported (dump ID kept), score 73 |
| 73946 | Crowned by the Crescent Moon                  | 10    | ✓ imported (dump ID kept), score 81 |
| 73962 | Niche of Grace in Royal Halls                 | 6     | ✓ imported (dump ID kept), score 75 |
| 73847 | The Golden Crimson Dome                       | 14    | ✓ imported (dump ID kept), score 74 |
| 81393 | Dialogue with the Eternal Sphinx              | 178   | ✓ imported (dump ID kept), score 92 |
| 81472 | Sorrow of the Andalusian Exile                | 166   | ✓ imported (dump ID kept), score 95 |
| 75173 | A Satirist Cursing His Reflection             | 4     | ✓ imported (dump ID kept), score 82 |
| 57434 | Captive of the Triple Prison                  | 4     | ✓ imported (dump ID kept), score 84 |
| 80768 | Wallada on Ibn Zaydun                         | 4     | ✓ imported (dump ID kept), score 79 |
| 3170  | Abu Dulama Roasts Himself                     | 8     | ✓ imported (dump ID kept), score 71 |
| 45678 | Forsaking Ruins for Glowing Wine              | 8     | ✓ imported (dump ID kept), score 82 |
| 42517 | Lamentations of an Empty Hearth               | 24    | ✓ imported (dump ID kept), score 71 |
| 27139 | The Night Visitor                             | 84    | ✓ imported (dump ID kept), score 97 |
| 63123 | When the Ear Loves Blindly                    | 6     | ✓ imported (dump ID kept), score 82 |
| 68102 | Sorrow of Exile and Farewell                  | 78    | ✓ imported (dump ID kept), score 94 |
| 83269 | Whispers of the Eternal Forest                | 284   | ✓ imported (dump ID kept), score 95 |
| 16924 | Elegy for a Cat                               | 114   | ✓ imported (dump ID kept), score 84 |
| 66495 | The Silver Boat of Eid                        | 4     | ✓ imported (dump ID kept), score 80 |
| 52644 | Self-Respect and Wandering Days               | 112   | ✓ existing row, translation added   |
| 79736 | Recalling Blooming Meadows                    | 32    | ✓ existing row, translation added   |
| 40978 | The Heart of the Necklace                     | 82    | ✓ existing row, translation added   |
| 89750 | The Art of the Feast (Excerpt)                | 16    | ✓ excerpt of 75701, lines 1–16      |
| 89751 | Sentinel of the Timeless Sands (Excerpt)      | 10    | ✓ excerpt of 81393, lines 1–10      |
| 89752 | Kinship of Sorrow and Exile (Excerpt)         | 12    | ✓ excerpt of 81472, lines 1–12      |
| 89753 | The Fever That Visits at Night (Excerpt)      | 16    | ✓ excerpt of 27139, lines 41–56     |
| 89754 | A Moon Left in Baghdad (Excerpt)              | 12    | ✓ excerpt of 68102, lines 29–40     |
| 89755 | Eternity Whispers Through the Reeds (Excerpt) | 22    | ✓ excerpt of 83269, lines 253–274   |
| 89756 | Elegy for a Cat (Excerpt)                     | 12    | ✓ excerpt of 16924, lines 1–12      |
| 89757 | Echoes of Antioch in Stone (Excerpt)          | 14    | ✓ excerpt of 52644, lines 43–56     |
| 89758 | Can the Full Moon Hide (Excerpt)              | 4     | ✓ excerpt of 79736, lines 21–24     |
| 89759 | The Centre Bead of the Necklace (Excerpt)     | 20    | ✓ excerpt of 40978, lines 1–20      |
| 89760 | Elegy of Severed Bonds (Excerpt)              | 12    | ✓ excerpt of 41998, lines 1–12      |
