# First Run worklog

The [design inventory](FIRST-RUN-INVENTORY.md) links the reference stills and motion. The design checkpoint is `5363e09`. A segment moves to App flow only after the integration lead validates it on the exact deployed preview. Local evidence is in `web/qa/out/first-run/`.

| Segment | Owner | Status | Local evidence |
| --- | --- | --- | --- |
| O.0 Arrival and shell | Integration lead | Validated locally | Timed and fast-forward paths, mark handoff, direct entry, draft reload, short and desktop widths. `first-run-arrival.spec.ts`, `09-12-guide.spec.ts`, lead captures. |
| O.0b Sign-in | Integration lead | Validated locally | Mock success to Tonight, Not now, Escape and focus return passed. Live account return still requires preview verification. |
| O.1 Name | Setup | Validated locally | Mapped and unmapped Latin names, Arabic input, keyboard and greeting, corrected duplicate node and focus styling. Setup captures and trace. |
| O.2 Reading | Setup | Validated locally | Touch and keyboard lens, fixed verse anchors, sound and translation layers, vowel toggle. Setup captures and trace. |
| O.3 Reciter | Setup | Validated locally | Real clips, cues, clip failure and retry, stop on navigation. Setup captures and trace. |
| O.4 Page | Setup | Validated locally | Three palettes, local time boundaries and explicit override. Setup captures and trace. |
| O.5 In every poem | Tour | Validated locally | Six visual beats, Word → Poem → Poet, route controls and silent fixtures. Paired screenshots and trace. |
| O.6 Chosen for you | Tour | Validated locally | Five visual beats, progress and fan loops, no app actions. Paired screenshots and trace. |
| O.7 Your way around | Tour | Validated locally | Five visual beats, no keeps/progress/place writes, WebKit short viewport swipe. Paired screenshots and trace. |
| O.8 Threshold | Landing | Validated locally | All four edit returns, draft retention, mark settles and dot pops. Finish captures and recording. |
| O.9 First poem | Landing | Validated locally | Editorial fixture opens with Journey ownership and Back, both other exits, arch motion. Finish captures and recording. |
| O.11 Replay | Landing | Validated locally | Cancel, focus return, prefill, abandon and confirm including no progress writes. Finish captures and recording. |

## Decisions

- The device-page flag persists alongside existing preferences. The swatches resolve against the storyboard’s 06:00 and 18:00 local boundaries, and a manual page choice turns the flag off.
- The two samples are excerpts of the app’s stored Orus and Sulafat recordings for poem 89740. They match the displayed verse and ship with verified word cues. Selecting a reciter triggers its sample, and entering the screen stays silent.
- The mock Twelve Poems fixture contains its first two steps. Preview validation uses the live published collection and count.
- The tour uses staged data and silent demonstrations. The O.5 Understand card follows the approved design independently of the production drawer.
- The existing sign-in provider gate still governs which providers are available. The mock included Apple for visual review.

## Preview

Waiting for the integrated Vercel preview.
