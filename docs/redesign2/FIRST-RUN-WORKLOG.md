# First Run worklog

The [design inventory](FIRST-RUN-INVENTORY.md) links the reference stills and motion. The design checkpoint is `5363e09`. The integration lead validated and moved each passing segment against preview commit `f803811`. Local evidence is in `web/qa/out/first-run/`.

| Segment | Owner | Status | Local evidence |
| --- | --- | --- | --- |
| O.0 Arrival and shell | Integration lead | Moved to App flow | Timed and fast-forward paths, mark handoff, direct entry, draft reload, short and desktop widths. `first-run-arrival.spec.ts`, `09-12-guide.spec.ts`, lead captures. |
| O.0b Sign-in | Integration lead | Validated locally · live callback pending | Mock success to Tonight, Not now, Escape and focus return passed. On preview the real provider action reached Google. Successful live return and restored account preferences still require a test account. |
| O.1 Name | Setup | Moved to App flow | Mapped and unmapped Latin names, Arabic input, keyboard and greeting, corrected duplicate node and focus styling. Setup captures and trace. |
| O.2 Reading | Setup | Moved to App flow | Touch and keyboard lens, fixed verse anchors, sound and translation layers, vowel toggle. Setup captures and trace. |
| O.3 Reciter | Setup | Moved to App flow | Real clips, cues, clip failure and retry, stop on navigation. Setup captures and trace. |
| O.4 Page | Setup | Moved to App flow | Three palettes, local time boundaries and explicit override. Setup captures and trace. |
| O.5 In every poem | Tour | Moved to App flow | Six visual beats, Word → Poem → Poet, route controls and silent fixtures. Paired screenshots and trace. |
| O.6 Chosen for you | Tour | Moved to App flow | Five visual beats, progress and fan loops, no app actions. Paired screenshots and trace. |
| O.7 Your way around | Tour | Moved to App flow | Five visual beats, no keeps/progress/place writes, WebKit short viewport swipe. Paired screenshots and trace. |
| O.8 Threshold | Landing | Moved to App flow | All four edit returns, draft retention, mark settles and dot pops. Finish captures and recording. |
| O.9 First poem | Landing | Moved to App flow | Editorial fixture opens with Journey ownership and Back, both other exits, arch motion. Finish captures and recording. |
| O.11 Replay | Landing | Moved to App flow | Cancel, focus return, prefill, abandon and confirm including no progress writes. Finish captures and recording. |

## Decisions

- The device-page flag persists alongside existing preferences. The swatches resolve against the storyboard’s 06:00 and 18:00 local boundaries, and a manual page choice turns the flag off.
- The two samples are excerpts of the app’s stored Orus and Sulafat recordings for poem 89740. They match the displayed verse and ship with verified word cues. Selecting a reciter triggers its sample, and entering the screen stays silent.
- The mock Twelve Poems fixture contains its first two steps. Preview validation uses the live published collection and count.
- The tour uses staged data and silent demonstrations. The O.5 Understand card follows the approved design independently of the production drawer.
- The existing sign-in provider gate still governs which providers are available. The mock included Apple for visual review.

## Preview

- [Vercel preview at f803811](https://poetry-bil-araby-7gjk5wc72-huggingpants-projects.vercel.app/new/). In headed Chrome, traversed the complete welcome with saved choices, inspected the staged motion, confirmed the live editorial question and 12-step count, opened its Journey reader, used Back and both alternate exits, and replayed with the saved name. Both deployed clips started and progressed as media, and the Sulafat clip stopped on exit. Local owner checks also covered WebKit, reduced motion and short viewports. No subjective listening check was performed.
- Typecheck, lint, application build, 97 unit tests, and eight focused First Run Playwright tests passed. The broader Playwright run passed 132 of 133. The existing read-along test timed out waiting for a highlighted word under parallel load and passed when rerun alone.
- In the canvas, the validated Arrival, O.1–O.9 and replay boards and storyboards are in **App flow**. The old 9.1–9.3 boards are in Archive. O.0b and its split storyboard remain in **First run · proposal**. The QA and prototype boards remain in First Run for reference.

## Setup and tour refinements

- The name preview and threshold share English sound rules and established Arabic spellings. The fallback approximates unfamiliar pronunciations.
- The reading preview holds both Arabic baselines steady. English sits directly under the Arabic in its own mode and slides below the sounds layer as it opens.
- Each tour row is selectable. Its demo plays and holds on that row until the reader picks another. Explore's era cards sweep left while the feelings sweep right.
- Six headed Chromium setup and tour checks passed, including intermediate reading-layer height, keyboard selection, manual scene holds, opposite track directions, and reduced motion.

## Reading composition and heading focus

- Corrected the reading preview to match O.2. Arabic-only is compact and centered. Each translation or sounds layer expands the verse group around the center of the same panel. Both folds and the lens slide keep their storyboard timings.
- Kept programmatic focus on the new setup heading for accessibility and suppressed the visual outline on that heading. Interactive controls retain their focus indicators.
- Four headed Chromium setup tests passed, including the expanding verse geometry and desktop heading focus.

## Local name lookups

- The greeting and threshold use established overrides, then the bundled arabnamer name pairs, then CMUdict pronunciations rendered into Arabic. A name missing from both keeps the generic Arabic greeting and remains in the English greeting. Names are never sent in lookup requests.
- Come in prefetches the small name-pairs asset. CMUdict loads only for unresolved Latin input after a short typing pause. Both assets are cached for the session. Upstream revisions and license notices are in `web/public/names/SOURCES.txt`.
- TODO for implementation: evaluate the full offline arabnamer model for names absent from both sources. Benchmark spelling quality and mobile cold start before choosing a runtime. See the inline TODO in `arabicName.ts`.

## WebKit vowel-mark motion fix

- Reproduced the stretched ḍamma above the shadda in حُبُّ while closing the reading layers in headed WebKit. Kept each Arabic line on its own composited surface while its layout slot moves with the lens.
- The vowel-marks switch now swaps a single text run, so the letter strokes stay fully visible. The lens, layer fold, and switch thumb still animate.
- Regular-speed playback comparing both fixes is in `web/qa/out/first-run/reading-comparison/reading-before-after.mp4`. The five focused headed Chromium setup tests passed.

## Shared reading controls

- The A2 tab bar settles the icon before the resizing pill and reveals the label in place. The Aa and First Run lens shares the indicator and keeps all three bilingual labels stationary. In both controls, only the outgoing and incoming selections change foreground contrast.
- Reader and First Run share the folding verse preview. Reader, You, Developer mode and First Run use the same switch. The tour uses the app's tab visuals, feeling chip labels and Continue strip titles. The Continue medallion artwork is tracked in #877.
- The Parchment reciter palette follows the original First Run reference. The welcome lattice and easing use the existing theme and motion tokens.
- Headed WebKit checks cover the tab animation, rapid retargeting, keyboard selection, verse expansion, switch dimensions, all three page palettes and reduced motion at 360 px.

## First Run preview feedback

- The welcome uses the finished mark settle from M.2 Threshold, followed by the wordmark, both lines of poetry, the attribution, and the remaining copy and actions. Come in is available after 1.32 s, and its Arabic label uses normal letter spacing.
- Zayd · زيد replaces Azzam in First Run and the threshold. The selected voice ID and stored Orus clip carry forward.
- Page changes expand a feathered radial mask from the center of the chosen swatch. Each tour finishes the selected scene and continues on its own. The arch measures the remaining height so the primary action fits on a 320 × 568 phone.
- All 13 First Run journeys passed in headed Chromium. Separate headed WebKit and Chromium checks covered ink interpolation, the new reciter label and all three tour actions at 320 × 568.
- Compact viewports use smaller welcome branding and reciter artwork, shorter reciter copy, square page swatches, and a tighter threshold with a smaller mark. Headed WebKit and Chromium checks confirmed that the primary actions fit at 320 × 568 and 375 × 667 and that the regular dimensions are preserved at 390 × 844.
- The welcome underlines Sign in. On compact screens, the reading slider shows English labels, the verse preview keeps all three modes in view, and the threshold keeps its first-poem button at the bottom.
