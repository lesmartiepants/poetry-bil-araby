# Voice x poem mood: starting hypothesis

Source: the user's 25 Nov 2026 blind picks. Each voice-by-poem cell is one clip, so this is a hypothesis to test in round 2, not a finding. Machine-readable copy: `voice-mood-hypothesis.json`.

## Overall liked rate

| Voice     | Liked | Note                                   |
| --------- | ----- | -------------------------------------- |
| Zephyr    | 5/5   | bright, female                         |
| Sulafat   | 4/5   | warm, female                           |
| Orus      | 3/5   | firm, male                             |
| Iapetus   | 3/5   |                                        |
| Autonoe   | 3/5   |                                        |
| Enceladus | 3/6   | breathy, male; the current app default |

## Pairing hypothesis

- **grave / elegiac / longing / somber**: Orus (liked 3/3 there, 0/2 on bold poems). Zephyr and Sulafat are also good.
- **bold / declamatory / ambitious / playful**: Enceladus (liked 2/2 there, 0/3 on grave poems), Iapetus, Autonoe and Sulafat. Avoid Orus.
- **any mood**: Zephyr, the safe default.

## Evidence by poem

| Poem                                        | Mood                              | Liked                          | Not picked                  |
| ------------------------------------------- | --------------------------------- | ------------------------------ | --------------------------- |
| 85954 Darwish, To My Mother                 | longing                           | Orus, Zephyr, Sulafat          | Enceladus, Iapetus, Autonoe |
| 69720 Ibn al-Wardi                          | somber reflection on fallen power | Orus, Zephyr, Sulafat, Autonoe | Enceladus, Iapetus          |
| 86021 Majnun Layla, I Pass by the Dwellings | love and longing                  | Orus, Zephyr, Iapetus          | Enceladus, Sulafat, Autonoe |
| 85909 al-Mutanabbi                          | resolve and ambition              | all except Orus                | Orus                        |
| 46151 Abu Nuwas                             | playful defiance                  | all except Orus                | Orus                        |

## Round 1 context

The baseline style (the 25 Nov chooser recipe) beat two style-sentence edits in the user's blind picks. Takes of the same prompt varied more than prompts did.
