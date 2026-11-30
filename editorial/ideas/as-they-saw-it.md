# As They Saw It · كما رأوها — idea backlog

A proposed series of collections. Each poem should **show you something before it tells you anything**: a gesture, a job, a room, a joke. The aim is ambition #3 of the [Editorial Guide](../EDITORIAL-GUIDE.md): a reader today recognises a person, not a period piece.

Status: **ideas for Siraj to choose from.** None of these are cards yet. When one moves forward, give it its own file in `collections/` built from the [Card Template](../CARD-TEMPLATE.md), and add it to the Editorial Guide's file list.

Corpus key: **✓ id** = verified in the live app corpus (2026-11-29) · **source** = not found in the app corpus, so fill it through the AGENTS.md "Fill a card's corpus gaps" steps.

## The series device: a "Set the scene" card

This is a new insight layer that comes _before_ the poem and is separate from history. Write it as a short stage direction: place, time, light, what you would see.

> _Basra, a summer night, around 1950. Families carry their beds up onto the flat roofs to sleep in the cooler air. Remembered from a hospital bed, about 1963._

Rules:

- Always say whether the scene is **witnessed**, **remembered** or **imagined** by the poet. Al-Sayyab's roof is remembered; the baker is witnessed.
- Keep it to two sentences, with no interpretation. Leave the turn of the poem for the reader.
- An optional one-line **Then / Now** mirror can follow it (e.g. "Iraqi families still sleep on roofs during summer power cuts"). Only use it when it's true and checkable.
- Any illustration is labelled as an interpretation, never presented as a historical record.

App note: `Collection` (`web/core/types.ts`) has no series grouping and no scene field. Both would need a small schema addition before the series ships.

**Name options:** _As They Saw It · كما رأوها_ (series) · _They Were Just People_ (could be the series name instead of collection C).

---

## A. The Street at Dawn · الشارع عند الفجر

**Question:** What did an ordinary morning in a medieval city look like, smell like, sound like?

| Poem                                                  | Corpus  | Why it belongs                                                                                                                                                                      |
| ----------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ibn al-Rumi, _The Swift Baker_ · ما أنس لا أنس خبازاً | ✓ 86112 | 9th-century Baghdad. The dough goes from a ball in his palm to a round "like the moon" in the time a ripple spreads when a stone hits water. It's a street-food video in six lines. |
| Ibn al-Rumi, _Memory of the Baker_                    | ✓ 85487 | **Duplicate** of 86112 (unvocalised variant). Pick one, preferably 86112, and flag the other for dedupe.                                                                            |
| Ibn al-Rumi, the zalabiya seller frying at dawn       | source  | The same eye on a different stall: a man frying sweet dough at dawn.                                                                                                                |

Gap: needs 3–5 more scenes of markets, workshops and streets.

## B. Still Standing · ما زال قائماً

**Question:** What did poets see in places you can still visit? (This is about places that survive. _At the Ruins, We Begin_ covers places that are lost.)

| Poem                                                                                   | Corpus | Why it belongs                                                                                                                                                        |
| -------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ibn Zamrak, verses carved on the walls of the Alhambra (Granada)                       | source | You can stand in the room and read the poem on the wall. The corpus has only 2 Ibn Zamrak poems (73865, 87346), and neither is an inscription.                        |
| Al-Buhturi, the Sīniyya on the Arch of Ctesiphon (Īwān Kisrā) · صنت نفسي عما يدنس نفسي | source | A 9th-century visitor stares at a battle mural so lifelike he wants to touch the soldiers. The arch still stands in Iraq. Not among the corpus's 45 al-Buhturi poems. |

Gap: needs more surviving places: the Umayyad Mosque, the Damascus Ghouta, Córdoba, the Nile, Jaykur.

## C. They Were Just People · كانوا بشراً مثلنا

**Question:** Flirting, gossip, showing off, roasting yourself — what hasn't changed?

| Poem                                                                                    | Corpus  | Why it belongs                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wallada bint al-Mustakfi, _By God, I Was Made for High Things_ · أنا والله أصلح للمعالي | ✓ 86612 | Tradition says she had these lines embroidered on her sleeves: the medieval slogan T-shirt. **Already #7 in _Women Who Wrote the Canon_**, so a second placement needs a different reader cue. |
| Al-Hutay'a, insulting his own face reflected in water · أرى لي وجهاً شوّه الله خلقه     | source  | A 7th-century selfie roast. The corpus has 8 al-Hutay'a poems, but not this one.                                                                                                               |
| Umar ibn Abi Rabi'a (attributed), three sisters spot him · قالت الكبرى أتعرفن الفتى     | source  | Giggling gossip: "Isn't that Umar?" The attribution is debated, so say so. The corpus has 46 of his poems, but not this one.                                                                   |

Gap: needs more flirting and showing-off poems; Abu Nuwas and Ibn Zaydun are likely sources.

## D. Small Hands · أكفّ صغيرة

**Question:** How did parents write about their children?

| Poem                                                                 | Corpus  | Why it belongs                                                                                                                                                                      |
| -------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hittan ibn al-Mu'alla · وإنما أولادنا بيننا أكبادنا تمشي على الأرض   | source  | "Our children are our hearts walking on the earth; if the wind touches one, I can't sleep." It needs no gloss.                                                                      |
| Badr Shakir al-Sayyab, _The Moon's Touch_ · لمسة القمر               | ✓ 86339 | His daughters Ghayda' and Ala' tickling his face on the rooftop bed, **remembered** from a sickbed abroad (about 1963–64). Heavy: emotional intensity 92. Put it late in the order. |
| Ibn al-Rumi, elegy for his middle son · بكاؤكما يشفي وإن كان لا يجدي | source  | A father's grief from the same Baghdad as the baker. Not found by keyword among his 174 corpus poems.                                                                               |
| Nizar Qabbani, elegy for his son Tawfiq                              | source  | A modern bookend. Not among the corpus's 17 Qabbani poems.                                                                                                                          |

## E. Far From Home · بعيداً عن البيت

**Question:** Leaving to earn a living, and writing home.

| Poem                                                                           | Corpus                      | Why it belongs                                                                                                                                                   |
| ------------------------------------------------------------------------------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ibn Zurayq al-Baghdadi · لا تعذليه فإن العذل يولعه                             | source                      | Left his wife in Baghdad to earn money in al-Andalus. Legend says the poem was found under his pillow when he died. The legend is the scene; label it as legend. |
| The poets who emigrated to New York (Gibran, Abu Madi, Naimy)                  | partly                      | Gibran (20 poems) and Abu Madi (22) are in the corpus, but none of their emigration or New York poems has been chosen yet. Naimy (أخي) is not in the corpus.     |
| _Suggested:_ Abd al-Rahman I, the palm in Córdoba · تبدّت لنا وسط الرصافة نخلة | ✓ 86103 (also 85557, 87606) | The first emir of al-Andalus sees a palm tree and recognises a fellow exile. Not on your list; add it if it fits.                                                |

## F. Stuck at Home · حبيس البيت

**Question:** What does a life lived in one room look like?

| Poem                                                                                            | Corpus | Why it belongs                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Al-Ma'arri, "the prisoner of two prisons" (blindness and the house) · أراني في الثلاثة من سجوني | source | Reads differently after lockdown. **Correction:** 56595 is not this poem. The two-prisons lines are not in the app corpus, even though it has 214 al-Ma'arri poems. |

Gap: thin. Either find 3–4 companions (sickbeds, prison poems, winter indoors) or run it as a single Tonight pick.

---

## Tonight candidates

Short poems that are complete on their own and have one thing to notice. Only ✓ poems can go into the queue now.

| Rank | Poem                                                           | Corpus  | Draft Why Tonight                                                                                                                                                                                            |
| ---- | -------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Ibn al-Rumi, _The Swift Baker_                                 | ✓ 86112 | A ball of dough becomes a full moon in the time it takes a ripple to spread across water. Ibn al-Rumi watched a Baghdad baker at work and never forgot it.                                                   |
| 2    | Abd al-Rahman I, the palm in Córdoba                           | ✓ 86103 | A prince who fled across the whole Mediterranean stops in front of a single palm tree. He talks to it as though it had travelled the same road.                                                              |
| 3    | Badr Shakir al-Sayyab, _The Moon's Touch_                      | ✓ 86339 | Moonlight falls on a sick man's face and he feels his daughters' hands. The rooftop where they slept is now further away than the stars. Heavy and long, so better on a quiet night than early in the queue. |
| 4    | Wallada bint al-Mustakfi, _By God, I Was Made for High Things_ | ✓ 86612 | Four lines she is said to have worn on her sleeves. Already in a collection, so use it here only if the cue stays fresh.                                                                                     |
| —    | Al-Hutay'a, the self-roast                                     | source  | Would be the funniest Tonight pick in the queue once sourced.                                                                                                                                                |
| —    | Hittan ibn al-Mu'alla, "our children are our hearts"           | source  | Two lines; a perfect Tonight pick once sourced.                                                                                                                                                              |
