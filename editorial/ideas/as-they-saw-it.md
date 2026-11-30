# As They Saw It · كما رأوها — idea backlog

## Where this came from

It started with one poem. Reading al-Sayyab's _The Moon's Touch_ (86339), Siraj could _see_ it: a man lying on a roof under the sky, his daughters' small hands on his face. And then came the questions any curious reader would ask. Where were they? What era was this? Is that really what he's saying?

The answers make the poem better. In southern Iraq, families carried their beds onto the flat roofs on summer nights to sleep in the cooler air, and many still do. Al-Sayyab wrote the poem around 1963–64 from a hospital bed far from home. The rooftop is a memory, and he says it now feels further away than the stars.

That moment led to the idea behind this series. Some poems work like windows. They show you how people saw the world around them: their streets, rooftops, skies, jobs and homes. They also show the lived experience underneath, which is that these were people in the same way people are today. They played and giggled, flirted and gossiped, made fun of themselves, missed home, worried about their kids, and got stuck indoors. The goal is to **bridge that far-away world to the present day in a way that feels deeply relatable**, so a reader meets a person first and a period second.

What Siraj responded to most were the moments with a direct modern parallel: a baker's hands like a street-food video, verses worn on a sleeve like a slogan T-shirt, a poet roasting his own reflection like a selfie, a blind poet at home for decades reading like lockdown. That tone sets the voice for the whole series.

## The idea

A proposed series of collections. Each poem should **show you something before it tells you anything**: a gesture, a job, a room, a joke. The aim is ambition #3 of the [Editorial Guide](../EDITORIAL-GUIDE.md): a reader today recognises a person, not a period piece.

Status: **ideas for Siraj to choose from.** None of these are cards yet. When one moves forward, give it its own file in `collections/` built from the [Card Template](../CARD-TEMPLATE.md), and add it to the Editorial Guide's file list.

Sourcing results for every **source** row: [as-they-saw-it-sourcing.md](as-they-saw-it-sourcing.md).

Corpus column: **✓ In app** = text is in the app (ID given) · **✗ Not found** = no text anywhere we checked, so **research it or cut it**.

## The series device: a "Set the scene" card

This is a new insight layer that comes _before_ the poem and is separate from history. Write it as a short stage direction: place, time, light, what you would see.

> _Basra, a summer night, around 1950. Families carry their beds up onto the flat roofs to sleep in the cooler air. Remembered from a hospital bed, about 1963._

Rules:

- Always say whether the scene is **witnessed**, **remembered** or **imagined** by the poet. Al-Sayyab's roof is remembered; the baker is witnessed.
- Keep it to two sentences, with no interpretation. Leave the turn of the poem for the reader.
- An optional one-line **Then / Now** mirror can follow it (e.g. "Iraqi families still sleep on roofs during summer power cuts"). Only use it when it's true and checkable.
- Any illustration is labelled as an interpretation, never presented as a historical record.

App note: `Collection` (`web/core/types.ts`) has no series grouping and no scene field. Both would need a small schema addition before the series ships.

**Name options:** _As They Saw It · كما رأوها_ (series) · _They Were Just People_ (could be the series name instead of collection B).

---

## A. The Street at Dawn · الشارع عند الفجر

**Question:** What did an ordinary morning in a medieval city look like, smell like, sound like?

| Poem                                                  | Corpus         | Why it belongs                                                                                                                                                                      |
| ----------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ibn al-Rumi, _The Swift Baker_ · ما أنس لا أنس خبازاً | ✓ In app 86112 | 9th-century Baghdad. The dough goes from a ball in his palm to a round "like the moon" in the time a ripple spreads when a stone hits water. It's a street-food video in six lines. |
| Ibn al-Rumi, _Memory of the Baker_                    | ✓ In app 85487 | **Duplicate** of 86112 (unvocalised variant). Pick one, preferably 86112, and flag the other for dedupe.                                                                            |
| Ibn al-Rumi, the zalabiya seller frying at dawn       | ✓ In app 41157 | The same eye on a different stall: a man frying sweet dough at dawn.                                                                                                                |

Gap: needs 3–5 more scenes of markets, workshops and streets.

## B. They Were Just People · كانوا بشراً مثلنا

**Now a published card, retitled _Some Things Never Change_:** [card](../collections/they-were-just-people.md) (7 poems, live 2026-11-30).

**Question:** Where does a life from centuries ago look exactly like ours? The selfie roast, the slogan T-shirt, lockdown, gossip: parallels a reader today recognises before they know anything else about the poet.

| Poem                                                                                                                     | Corpus                                         | Why it belongs                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wallada bint al-Mustakfi, _By God, I Was Made for High Things_ · أنا والله أصلح للمعالي                                  | ✓ In app 86612                                 | Tradition says she had these lines embroidered on her sleeves: the medieval slogan T-shirt. **Already #7 in _Women Who Wrote the Canon_**, so a second placement needs a different reader cue. |
| Al-Hutay'a, insulting his own face reflected in water · أرى لي وجهاً شوّه الله خلقه                                      | ✓ In app 75173                                 | A 7th-century selfie roast. The corpus has 8 al-Hutay'a poems, but not this one.                                                                                                               |
| Umar ibn Abi Rabi'a (attributed), three sisters spot him · قالت الكبرى أتعرفن الفتى                                      | ✓ In app 89758 (excerpt of 79736, lines 21–24) | Giggling gossip: "Isn't that Umar?" The attribution is debated, so say so. The corpus has 46 of his poems, but not this one.                                                                   |
| Al-Ma'arri, "the prisoner of three prisons" (his blindness, his house, his soul in his body) · أراني في الثلاثة من سجوني | ✓ In app 57434                                 | Reads differently after lockdown. **Correction:** 56595 is not this poem. The three-prisons poem is not in the app corpus, even though it has 214 al-Ma'arri poems.                            |
| Wallada bint al-Mustakfi, on Ibn Zaydun after the breakup                                                                | ✓ In app 80768                                 | The medieval diss track. Four petty, slightly crude lines about her ex: "he glares at me sideways whenever I approach." It shows a funnier Wallada next to the slogan T-shirt.                 |
| Abu Nuwas, mocking the ruins opening · قل لمن يبكي على رسم درس                                                           | ✓ In app 45678                                 | The poet who memed the canon: "Tell the man standing to weep over faded camp-traces: what harm if he had sat down?" Pairs with _At the Ruins, We Begin_.                                       |
| Bashshar ibn Burd, the ear falls in love first · والأذن تعشق قبل العين أحياناً                                           | ✓ In app 63123                                 | Falling for a voice note. A blind poet, teased for loving someone he's never seen, answers that the ear brings the heart news just like the eye.                                               |

In reserve (in app): Abu al-Shamaqmaq, so broke the mice moved out (42517); al-Mutanabbi's fever as a shy night visitor (excerpt 89753); Abu Dulama roasting himself (3170).

## C. Small Hands · أكفّ صغيرة

**Question:** How did parents write about their children?

| Poem                                                                 | Corpus                                        | Why it belongs                                                                                                                                                                      |
| -------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hittan ibn al-Mu'alla · وإنما أولادنا بيننا أكبادنا تمشي على الأرض   | ✗ Not found                                   | "Our children are our hearts walking on the earth; if the wind touches one, I can't sleep." It needs no gloss.                                                                      |
| Badr Shakir al-Sayyab, _The Moon's Touch_ · لمسة القمر               | ✓ In app 86339                                | His daughters Ghayda' and Ala' tickling his face on the rooftop bed, **remembered** from a sickbed abroad (about 1963–64). Heavy: emotional intensity 92. Put it late in the order. |
| Ibn al-Rumi, elegy for his middle son · بكاؤكما يشفي وإن كان لا يجدي | ✓ In app 89759 (excerpt of 40978, lines 1–20) | A father's grief from the same Baghdad as the baker. Not found by keyword among his 174 corpus poems.                                                                               |
| Nizar Qabbani, elegy for his son Tawfiq                              | ✗ Not found                                   | A modern bookend. Not among the corpus's 17 Qabbani poems.                                                                                                                          |

## D. Homesick in a New Country · غريب في بلد جديد

**Question:** What does it feel like to start over somewhere that isn't home? Moving abroad for work, sending money back, missing your mother's cooking: the diaspora group chat, 1,200 years early.

| Poem                                                              | Corpus                                                                                  | Why it belongs                                                                                                                                                                                                                      |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Abd al-Rahman I, the palm in Córdoba · تبدّت لنا وسط الرصافة نخلة | ✓ In app 86103 (variants 85557, 87606)                                                  | The first emir of al-Andalus, a refugee prince who escaped the massacre of his family in Damascus, sees a lone palm in Spain and recognises himself: an exile too. Pick one version of the three and flag the others for dedupe.    |
| Ibn Zurayq al-Baghdadi · لا تعذليه فإن العذل يولعه                | ✓ In app 89754 (excerpt of 68102, lines 29–40)                                          | He left his wife in Baghdad to earn money in Spain: the migrant worker's poem. Legend says it was found under his pillow when he died. Label it as legend.                                                                          |
| The poets who emigrated to New York: Gibran, Abu Madi, Naimy      | Gibran ✓ 89755 (excerpt of 83269, lines 253–274) · Abu Madi ✓ 82417 · Naimy ✗ not found | Arab poets writing in Manhattan in the 1920s, the first immigrant group chat. Gibran (20 poems) and Abu Madi (22) are in the corpus, but their emigration and New York poems still need choosing. Naimy (أخي) is not in the corpus. |
| Mahmoud Darwish, _To My Mother_ · أحنّ إلى خبز أمي                | ✓ In app 85954                                                                          | His mother's bread and coffee: what anyone who has moved away misses first. **Already Tonight night 2**, so use it here as the collection's closer.                                                                                 |

---

## Tonight candidates

**Scheduled 2026-11-30 as Tonight nights 50–60 (2027-01-13 → 2027-01-23), in this order.** See the [Tonight](../tonight.md) table and release log for the final text, which made small accuracy edits to ranks 2, 3 and 6. Ibn Zamrak airs as 73946.

Tone: open with the modern-day parallel, land on one concrete image, and stop. The reader should recognise the moment before learning anything about the poet.

| Rank | Poem                                                                     | Corpus                                                          | Draft Why Tonight                                                                                                                                                                                                                                        |
| ---- | ------------------------------------------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Ibn al-Rumi, _The Swift Baker_                                           | ✓ In app 86112                                                  | A 9th-century street-food video. A Baghdad baker turns a ball of dough into a full moon in the time it takes a ripple to spread across a pond.                                                                                                           |
| 2    | Wallada bint al-Mustakfi, _By God, I Was Made for High Things_           | ✓ In app 86612                                                  | The medieval slogan T-shirt. A princess in Córdoba is said to have had these lines embroidered on her sleeves, so the whole city could read them as she walked by.                                                                                       |
| 3    | Abd al-Rahman I, the palm in Córdoba                                     | ✓ In app 86103                                                  | Homesick in a new country. A prince who fled across the Mediterranean spots a single palm tree in Spain and finds he has a fellow exile.                                                                                                                 |
| 4    | Badr Shakir al-Sayyab, _The Moon's Touch_                                | ✓ In app 86339                                                  | Iraqi families still drag their beds onto the roof on hot nights. Al-Sayyab remembers his daughters tickling his face up there, from a hospital bed far away.                                                                                            |
| 5    | Al-Ma'arri, the three prisons                                            | ✓ In app 57434                                                  | If lockdown ever shrank your world to a few rooms, al-Ma'arri lived that way by choice for nearly fifty years. Blind and rarely leaving his house in Ma'arra, he said he lived in three prisons: his blindness, his house, and his soul inside his body. |
| 6    | Al-Hutay'a, the self-roast                                               | ✓ In app 75173                                                  | A 7th-century selfie roast. He caught his reflection in the water and wrote an insult poem about his own face.                                                                                                                                           |
| 7    | Al-Buhturi, the mural at Ctesiphon (from the cut Still Standing section) | ✓ In app 89757 (excerpt of 52644, lines 43–56)                  | Like standing in front of a museum mural and half-expecting the figures to move. Al-Buhturi visits the ruined Persian palace at Ctesiphon, whose arch still stands in Iraq today, and has to touch the painted soldiers to be sure they aren't real.     |
| 8    | Ibn Zamrak, a palace that speaks (from the cut Still Standing section)   | ✓ In app 73946, 73962, 73847 (Alhambra inscription unconfirmed) | Some buildings come with a caption. Ibn Zamrak wrote palace poems in the building's own voice, and in Granada's Alhambra, verses like his are still carved into walls you can walk past today.                                                           |
| 9    | Wallada bint al-Mustakfi, on Ibn Zaydun                                  | ✓ In app 80768                                                  | The medieval diss track. After their breakup, Wallada wrote four lines about her ex glaring at her sideways whenever she walked in, and people are still quoting them a thousand years later.                                                            |
| 10   | Abu Nuwas, mocking the ruins opening                                     | ✓ In app 45678                                                  | For centuries, Arabic poems opened with a man weeping at an abandoned campsite. Abu Nuwas looks at him and asks the obvious question: why not just sit down and have a drink?                                                                            |
| 11   | Bashshar ibn Burd, the ear falls in love first                           | ✓ In app 63123                                                  | Ever fallen for someone from their voice note? Bashshar, blind from birth, says the ear can fall in love before the eye, and tells everyone teasing him exactly why.                                                                                     |
