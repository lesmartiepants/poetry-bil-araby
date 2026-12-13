# ReDesign2 work log (merge to production, then V3)

Standing instructions from the user (2026-11-24). Re-read this before each step.

1. Push migration `20261124000003` to production (dry run first, report what applied).
2. Push `claude/fervent-galileo-u0johv`, open the PR to `main`, merge once CI passes.
3. Check production: `/new` on Vercel and `/api/v2` on Render.
4. Editorial seed: the other agent is done; this session takes care of it. It is a production data write, so confirm with the user before running it.
5. Meanwhile a background agent starts V3 on a new branch. After steps 1–3, take over its work. Scope is ALL of V3 (every slice in BUILD-SPEC, not just doors), and every feature checked against its "Done when" criteria.
6. Then: write a script that screenshots the app and compares it to the mocks, and checks reactive states (loading, empty, error, signed in/out, kept/unkept, progress). Collect every issue, then fix them together.
7. Every design change goes into the app AND the design reference (canvas frame + its copy in `design/index.html`).
8. Never echo secrets. Never commit to `main` directly. Production writes need the user's confirmation.

## Progress

- [x] 1. Migration 20261124000003 in production (column and index already existed; now recorded)
- [x] 2. PR #752 merged into main (01683ec) after CI green and test-agent sign-off. Production DB was already up to date, so deploy.yml's db push is a no-op.
- [x] 3. Production checked (2026-11-25): https://poetry-bil-araby.vercel.app/new/ loads on a phone viewport with no errors; calls Render /api/v2 and Supabase; Tonight = seed night 1; journey + collection from the seed; card.png 200. deploy.yml migration step failed on CLI v3 config → fix PR #754 merged (7995edd) after sign-off.
  - QA issues seen in production for step 6: (a) Tonight on a shorter phone (iPhone 13, 664px tall) the ENTER door overlaps the WHY TONIGHT text; (b) poet of the week reads "· 295 poems" with an empty era; (c) Explore's poet row leads with obscure poets (Yarbu'i, Rabi'ah, Fahl…); (d) Pathways doors are the old ones (V3 agent); (e) Tonight requests `/api/v2/poems/` with an empty id before tonight loads (`usePoem('')` needs `enabled: !!id`); (f) live test 9.5–9.6 (Pathways) failed on main CI after the merge: the PATHWAYS tab kept detaching for 30s, but it passed on the PR and passes locally in a CI-like setup, so it's timing-dependent; rerun passed (flaky confirmed); the test agent is hardening it (wait for Tonight's content before clicking the tab).
- [x] 4. Editorial seed in production (user approved; launch 2026-11-25; 2 collections, 24 steps, 49 Tonight picks to 2027-01-12)
- [x] 5. V3 taken over and finished: #759 (screens vs mocks), #762 (state QA and fixes), #772 (You, Library A–Z rail, search from Library). Others merged #760 sign-in sync, #765 link previews, #766/#767 doors, #769 six reciters, #770 reader end, #774 developer panel.
  - V3.1: 9.2 to match NWelcomeRead ("<NAME>, HOW WOULD YOU LIKE TO READ?", row descriptions, "BEGIN WITH TONIGHT'S POEM"); 9.3 Tonight "WELCOME · YOUR FIRST POEM" missing; 9.8 journey complete vs NJourneyDone; Pathways journey list vs NDoors (START HERE card + rows).
  - V3.3 Collections and V3.4 Search: audit against Done-when + mocks.
  - V3.5 You: audit 12.3–12.7 vs mocks; fix frames.json 12.1 mapping (NYou is 12.3; 12.1 is FRYouV1). Next poem left the UI (doors replace it).
  - QA notes: 2.18 reasons repeat "A change of voice" with fixture data; 2.17 end lacks the reader dock shown in the mock.
- [x] 5b. PR #759 merged (5249a7f).
- [x] 5c. Editorial subtitles: PR #761 merged; column migrated and seeded in production (2026-11-25).
- [x] 6. State QA (`npm run qa:states`, 53 cases, green) found and fixed together on claude/redesign2-qa-fixes: shared `Pending`/`LoadNote` primitives (skeleton while loading, "Try again" on failure) on every screen that showed nothing on error; unknown feeling/collection/list links say so; ENTER door no longer covers WHY TONIGHT on short phones; poet of the week hides the empty era dot; `usePoem('')` no longer fetches; "somewhere new" reasons vary; duplicate React key on journey complete.

- [x] Test agent: #763 merged (one web.yml run per push, guide.js doors tests, web/feature-manifest.json + check:features, daily prod smoke). Rule stands: every PR gets its sign-off before merge. Open question for the user: make live-supabase required.
- [x] Editorial: Your First Seven + The Foundational Voices published in production 2026-11-28 (#771 records the seed); poem 85330 title and line 3 corrected. Deferred by the user: new journeys, poet-of-the-week notes, 20 collections, regions.

## Still needed for a complete app (not covered by steps 1–6)

- [x] 7. Recitation live: #764, #781, #783 (Live stream + AUTO/LIVE/REST switch), #784 merged. **Shipped on Gemini 3.8 Flash TTS (2026-11-30):** #796 (3.8 Flash, 25 Nov persona style, temperature unset; C2PA chunk dropped; refusal/cut-off/length gates, no STT gate; m4a 64k via ffmpeg-static; Orus + Sulafat defaults; no 2.5 fallback). All 91 curated poems pre-generated by batch in Orus (2 takes, shorter one kept) and Sulafat (1 take); _To My Mother_ (85954) uses the user's hand-picked Iapetus take for the male slot. Other poems are generated on demand. Voice previews regenerated on 3.8. Left: a real-phone listen (user); 3.8 Live never sends `turnComplete` (Phase 5). Findings and playbook: `voice-optimization/VOICE-MOOD-FINDINGS.md`, `BATCH-PLAYBOOK.md` (local, untracked).
  - Voice optimization (2026-11-29, branches `claude/voice-optimizer*`, files in `voice-optimization/`, audio gitignored): 2.5 TTS is past its earliest shutdown date, so the target is 3.8 Flash / Flash-Lite / 3.8 Live sounding like the user's 25 Nov chooser picks. Phase 1: whole-clip acoustic measures do not predict the picks (LOO AUC at chance); line-end pitch fall and pitch steadiness lean weakly towards them. Round 1 (16 takes, all gates passed): take-to-take spread ≥ prompt-to-prompt spread, so best-of-N selection likely beats prompt tuning. Built: pairwise blind review + Bradley-Terry ranking, a reading-profile tagger the user validates by ear. Scorers vs the user's labels: Gemini 3.1 Pro judge 0.67–0.73, DTW contour ≤0.61, both under the 0.75 bar, so the user's ear stays the scorer; profile tags show no style families. User's round 1 picks: the 25 Nov baseline recipe wins (0.69); the added gentle-endings / steady-pitch sentences lose; one prompt's two takes landed at the top and bottom, so next is many baseline takes + pick (round 2: Zephyr/Enceladus + Flash-Lite), pending the user's go and the 3.8 Live page. Round 2 (3.8 Flash, baseline prompt, 4 new poems from Your First Seven + Tonight, 1 take per voice × temperature; Sulafat not run, call cap): Enceladus wins overall (71% of cross-voice comparisons; 83% on bold poems, 60% on grave), Orus about even, Zephyr last (25%, and 3 of its takes skipped lines). The voice-to-mood hypothesis from the 25 Nov picks did not hold, except Enceladus on bold poems. Temperature: default (unset) 67%, 1.4 53%, 0.5 32%; the user flagged too-frequent breathing and a tashkeel error at 0.5. Enceladus at default temperature was top or near-top on all 4 poems. Root cause of the 3.8 REST end spike found: the API's WAV carries a trailing C2PA provenance chunk that was decoded as audio; the lab now keeps only the WAV data chunk. `geminiTts` in `server/redesign2.js` must do the same before production moves to 3.8 (2.5 has no such chunk). Rounds 3–4 (ship yes/no ratings, 16 poems across feelings): Sulafat is the female voice (17/19 shippable across both rounds; Autonoe 4/8, Zephyr out). Enceladus stays the male voice but ships only ~50–57% of single takes whatever the model or temperature (3.8 Flash default/0.1, Flash-Lite default/0.1); with 2 takes per poem a shippable one existed on 15 of 16 poems. Batch accepts the styled body and shipped like normal calls (4/8 vs 8/14), so it is usable. Flash-Lite was no better and dropped lines at 0.1; 3.8 Flash dropped a last line in 2 of 16 takes, so the STT gate plus regenerate is mandatory. Proposed pre-generation recipe (awaiting the user's yes): 3.8 Flash, 25 Nov style, temperature unset, via batch; Sulafat 1 take per poem, Enceladus 2 takes + the user picks on the fast review page. Review tooling: keyboard M/N ship page with resume-by-number, a token-locked LAN review server that auto-saves results (branch `claude/voice-round4`). Lead for later (Phase 5): fresh 3.8 REST WAVs clip at full scale in the last 90 ms while 3.8 Live and the 25 Nov m4a files are clean.
- [x] 8. Rest of V3: #772 merged. Left: long-press on the mark while playing; 8.5 mock details (white Arabic names, ARABIC A–Z menu, outlined button); poet bios 427/966 and regions 6/966 (editorial).
- [ ] 9. Editorial content complete in production: 4 journeys, 24 collections, a featured poem a day, step names, poet regions.
- [ ] 10. Short share links: deferred by the user.
- [ ] 11. Parity check: deferred by the user.
- [x] 12. Production smoke: web-prod-smoke.yml runs after deploys and daily.
- [ ] 13. Real-phone pass: iOS Safari and Android Chrome (safe areas, share sheet, audio autoplay, keyboard).
- [ ] 14. Cut-over: started 2026-12-12 at the user's request. See "Web primary: cut-over, gates, repo layout" below.
- [x] Minor: QA 2.5 click selector (frame 2.5 now clicks the dock INSIGHTS button; capture shows the sheet).

## Credential cleanup (confirm with the user before changing anything)

The local `.env` (gitignored) was rebuilt on 2026-11-28 from Render, Vercel, the Supabase CLI and the keychain. Each key carries an inline note saying where it is used and why. These are candidates for removal or cleanup. **Confirm each one with the user first**: several also live in Vercel, Render or GitHub secrets, and removing them there is a production change.

- [ ] **Duplicates.** Pick one name for each pair, update code, CI and docs, then drop the other:
  - `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_SECRET_KEY`;
  - `SUPABASE_PERSONAL_ACCESS_TOKEN` and `SUPABASE_ACCESS_TOKEN` (CLAUDE.md uses the first).
- [ ] **`SUPABASE_ANON_KEY`** (from the Supabase CLI): the repo never reads it, and it differs from Vercel's `VITE_SUPABASE_ANON_KEY`. Ask whether the anon key was regenerated.
- [x] **`VITE_GEMINI_API_KEY`**: removed from Vercel (Production, Preview, Development) on 2026-12-12 with the CLI, at the user's request. No browser code reads it any more (checked 2026-12-12: no `src/` or `web/` reference; AI goes through the server's `/api/ai`), so no bundle carries it. Remove it from Vercel at cut-over (user confirms). Local batch scripts still accept it as a fallback for `GEMINI_API_KEY`; the pipelines PR drops that.
- [ ] **Unused keys from Vercel's Supabase integration**, which the repo never reads: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `POSTGRES_HOST`, `POSTGRES_DATABASE`, `POSTGRES_USER`. Vercel also holds `POSTGRES_PASSWORD`, `POSTGRES_URL*`, `POSTGRES_PRISMA_URL` and `SUPABASE_JWT_SECRET`, which were not copied locally. Remove them from Vercel, or disconnect the integration.
- [ ] **`STAGING_DATABASE_URL`** and the Render staging service (`poetry-bil-araby-staging`): keep them only if staging is still used.
- [ ] **`RENDER_API_KEY`**: this is the Render CLI session token, and it leaked once in an agent transcript on 2026-11-28. The user should revoke it and run `render login`, then refresh `.env`.
- [ ] **CLAUDE.md**: document the `.env` convention. Production Postgres lives in `.env` as `PROD_DATABASE_URL`, never as `DATABASE_URL`, because `server.js` connects to `DATABASE_URL` and local servers would hit production.

## Continue reading per tab + sync (#820 follow-up, 2026-12-01)

Branch `worktree-redesign2-polish` (worktree `.claude/worktrees/redesign2-polish`), draft PR #856. Poet regions are separate: draft PR #857 (merging it writes 723 regions to production).

**To resume:** read this section and `git log origin/worktree-redesign2-polish`, then continue from "Next:". Tick a box and commit + push this file with each step's code.

**Decisions (Siraj, 2026-12-01)**

- One unfinished poem **per tab** (Journey, Explore, Library) instead of one for the whole app. A poem belongs to the tab that opened it (`readerOwner()`; deep links and search → Explore). A poem sits in at most one slot; finishing it clears it everywhere. Each strip and the Library → Poems card show their own tab's slot; × clears only that tab.
- **Signed in, it follows the account**: table `public.reading_place`, primary key `(user_id, tab)`, `poem_id` null = cleared, RLS own rows. Not `user_settings.prefs`, because that blob is rewritten whole on every save.
- **Merge per slot, newest wins** (a cleared record counts). Refresh on app start, sign-in, and the tab becoming visible; writes are fire-and-forget after the local write. On sign-out the local slots are cleared.
- **Continue** restores `y` on the device that saved the place, and scrolls to verse `line` on another device.
- **Unchanged:** Pathways "FROM YOUR LAST POEM" doors (last _finished_ poem, `poem_reads`), and per-tab non-poem tab memory (`navigation.ts`).
- **Rules:** the migration is a production schema change when it merges (deploy.yml runs `db push`), so it needs Siraj's OK. Never push to main, never echo secrets. A Sonnet builder writes the code; Opus reviews and runs QA.

**Progress**

- [x] 0. Plan + this worklog
- [x] 1. Pure logic `web/core/logic/continueReading.ts` (slots, `putPlace`, `clearPoem`, `mergeSlots`, `restoreBy`) + unit tests — 8 new unit tests, 67 pass in core/logic. A cleared slot is a blank record with `at` (no device).
- [x] 2. Store `web/src/components/continueReading.ts` (per-tab hooks, device id, `syncPlaces`) — store keyed by tab; `slotTab()` maps You to Explore; `deviceOf()`; `syncPlaces`/`useSyncPlaces` (mounted in `Routes`).
- [x] 3. Reader writes its owner's slot; the end of the poem → `finishPoem` — owner is read when the poem opens (history has moved on by the time it is left); end in view → `finishPoem`.
- [x] 4. Strips and card read their own slot; Continue on another device scrolls to the line — Continue on another device passes `{line}` in history state; the reader scrolls verse `line-1` to 72 px from the top (the fixed back button) and spends it.
- [x] 5. API `places` in contract + supabase + mock; sync wired to auth and visibility — `places` in the contract (routed with the `library` domain, no new domain); mock gives `[]`/no-op when signed out; sign-out clears local slots from `useSyncPlaces`.
- [x] 6. Migration `reading_place` — `20261201181024_reading_place.sql`, not applied anywhere.
- [x] 7. Design record: note `fl_Continue820`, BUILD-SPEC, C25/C26 "one per tab", viewer rebuilt — canvas note, BUILD-SPEC, C25/C26, viewer rebuilt.
- [x] 8. Journeys updated (per-tab, other device, sign-out, doors unchanged) + full gate — gate green: typecheck, lint, vitest 67, playwright 121 passed + the known 2.2–2.3 failure (E2E_PORT=5281).
- [x] 9a. **Change (Siraj, 2026-12-07): the offer stays after finishing.** Each tab offers the poem you were last reading there, finished or not; only × removes it. Remove `finishPoem`/end-clears and the `!endSeen` condition (record when scrolled past 80px, listened, or reached the end); Continue and Start over no longer clear the slot (leaving re-saves it). Peeking at a poem and leaving at its title still changes nothing. One poem per tab, sync and × tombstones unchanged. Update design record (note, BUILD-SPEC, C25/C26) and journeys. — Done: reaching the end saves the last line (the 60 % rule never reaches it on a short poem); the card says "You read to the end · N lines"; journeys for finished-stays, short poem, card copy. Gate: vitest 67; playwright all green except the known 2.2–2.3 and a 6.3–6.6 lists flake (`page.goto` ERR_ABORTED) that also fails on 97f598a, before per-tab.
- [x] 9. Sonnet QA pass (mock), Opus review — no blockers or should-fixes across per-tab, finished-stays, peek, move, ×, Continue/Start over, listening (paused at the recited line, resumes), other device (verse 3 at 72 px), sign-out, 2 sizes × 3 themes. Screenshots in web/qa/out/continue2/ (gitignored). Nits: a 2-line poem counts as read on open (its end is in view); A–Z rail letters overlap the Poems card's right edge; sign-in restore not exercised. Opus review: migration RLS + supabase `places` fine; migration comment updated (492cb38).
- [x] 10a. Migration `20261201181024_reading_place` applied to production 2026-12-07 with Siraj's OK, in one transaction with its `supabase_migrations.schema_migrations` row (so deploy's `db push` skips it). Data API check: anon gets `200 []` (RLS). A–Z rail no longer touches the Poems card (`:has()` gutter). Google sign-in already allowed on `*-huggingpants-projects.vercel.app`.
- [x] 10b. Siraj's two-device test (2026-12-08): the poem synced but the position looked lost. Cause: another device put the saved verse (the furthest read, measured at 60 % of the screen) at the top, ~5 verses past where the reader was; Tonight's 4-line poem also fits one screen (saved line 4/4, y 0). Fix efcb27e: the verse goes back halfway down. Replayed on the preview with a 14-line poem: device A y 571, device B y 648, same verses in view.
- [ ] 10. PR #856 description updated; live two-browser check on the preview (Siraj signs in on two devices)

- [x] 10c. Merged main into the branch (2026-12-09). Both design versions kept: main's approved word-gloss layout (FRWordGloss frames, frN0/frN0a/frN4 notes, archive board) and this branch's Continue frames, C25 and fl_Continue820; the canvas was merged key by key (no key changed on both sides) and the viewer rebuilt. App.tsx runs both useSyncPlaces and main's useVoiceInUrl. Journeys now expect `?voice=Orus&source=auto` on poem addresses; the finishing test waits for the end doors to load before scrolling to the bottom. Manifest gains 4.8, 8.16, 8.17, 9.11; the spec says the verse returns to mid-screen. Gate: typecheck, lint, 95 unit, check:features, 124/125 journeys (2.2-2.3 also fails on main).

Next: Siraj re-tests on two devices with a longer poem; then Siraj merges #856 (this session does not merge).

## Web primary: cut-over, gates, repo layout (2026-12-12)

Plan (approved by the user 2026-12-12): `web/` becomes the site at `/`, the old app moves to `/old` and stays there indefinitely without a public Gemini key; then release gates, a rename-only repo layout (`legacy/`, `archive/`, `design/`, `server/`), content pipelines in `pipelines/`, and a mobile porting guide. Testing philosophy: few unit tests; every release proves no functional regression with journeys and the API contract. Each PR has a gate; a separate QA agent signs it off; evidence goes here.

Order: PR 1 cut-over → PR 1b release gates → PR 2 layout + CI retirement → PR 3 pipelines → PR 4 porting guide.

### PR 1: cut-over (`feat/cutover-web-primary`)

Changes: web `base: '/'` → `dist/`; old app `base: '/old/'` → `dist/old/` (wouter `<Router base>`, `version.json` under the base, PWA scope `/old/`, manifest relative, CategoryExplorer's hard link base-aware, a dismissible "previous version" pill). `vercel.json`: web builds first, then old; 308 `/new` → `/`, `/new/:path*` → `/:path*`, `/poem/:id` → `/p/:id`; `/old` rewrites. `web/public/sw.js` is a kill switch for the old root worker. Site files (privacy, terms, legal.css, favicon, icons, link preview, a new-app manifest) now in `web/public/`. Link previews match `/p/:id`, `/old/poem/:id` and the pre-cut-over paths.

Sign-in: both apps already return OAuth to the site root. The old app now leaves a `pba.legacy-sign-in` marker and `web/index.html` sends a marked callback to `/old/` (the mirror of the bounce the old index.html did for `/new`), so **no Supabase redirect-allowlist change is needed**. The new app clears a stale marker when it starts its own sign-in.

Gate:

- [x] Baseline recorded before any edit: `docs/redesign2/cutover/baseline-prod.json` (`node scripts/cutover-check.mjs https://poetry-bil-araby.vercel.app --out …`) and phone screenshots of `/`, `/new`, `/new/p/85954` in `docs/redesign2/cutover/baseline-shots/`. Production today: `/` old app, `/new…` new app, `/p/85954` falls to the old app with the generic preview.
- [x] Local build in deploy order (web, then old into `dist/old`): `/old` HTML references `/old/...` only; old worker registers `/old/sw.js` scope `/old/`; `dist/index.html` carries the sign-in bounce.
- [x] Secrets: no `AIza…` key anywhere in `dist/`; no browser code reads `VITE_GEMINI_API_KEY`.
- [x] Routing on a local emulation of vercel.json over `dist/`: `cutover-check.mjs --expect web-primary` passes every routing check (`/` `/p/:id` `/explore/feelings` `/you` new app; `/old`, `/old/poem/:id` old app; 308s for `/new`, `/new/p/:id`, `/poem/:id`; privacy, terms, manifest, favicon, link preview 200; `/sw.js` is the kill switch). Previews need the Vercel middleware, so they are checked on the preview deploy.
- [x] Kill switch rehearsal: `node web/scripts/check-sw-kill-switch.mjs` PASS (before: a root worker controls the page, 3 caches; after: no worker, no registration, only the `/old` precache left). The first two runs failed on the test itself (the stand-in page re-registered the worker; `waitForFunction` resolved on a promise), not on the kill switch.
- [x] Middleware: `src/test/link-preview.test.js` covers `/p`, `/old/poem`, and the pre-cut-over `/new/p`, `/poem`, `/new/...` named links; with auth and OAuth tests 39 passed.
- [x] Old app unit tests: `npm run test:run` 70 files, 1141 passed.
- [x] Web: tokens, typecheck, check:features, lint, 100 unit tests green. Mock journeys 140/141; the one failure (3.12 voice in the address after picking a voice) **also fails on main** (web.yml run 48978789682 on 35d8c56a). Main's live job also fails 2 recitation journeys (3.2). Main is red because no check is required: PR 1b fixes these before making checks required.
- [x] Old e2e against built `/old` (Desktop Chrome): all pass except tests that need the dev server (`window.__audioStore` is dev-only) or a real deployment (PWA spec, `verify-production-fixes`), which run on the preview instead.
- [x] Security review (automated) flagged an open redirect: `/new/:path*` sent `/new//evil.com` to `//evil.com`. Fixed in 3d36414e: the capture may not start with `/` or `\`; `cutover-check.mjs` now probes `/new//`, `%2F%2F`, `%5C`, `%5C%5C` and fails on any off-site redirect. On the preview every probe lands on the preview's own origin.
- [x] Preview deploy (3d36414e, https://poetry-bil-araby-7q1mj7ra7-huggingpants-projects.vercel.app): `cutover-check.mjs --expect web-primary --baseline docs/redesign2/cutover/baseline-prod.json` **all checks passed**, link previews included (`/p`, `/new/p`, `/poem` all give the "To My Mother" card). Labs, design-review, og, privacy, terms unchanged from baseline. Result in `docs/redesign2/cutover/preview-3d36414e.json`.
- [ ] Independent QA agent sign-off on the preview.
- [ ] **[USER]** remove `VITE_GEMINI_API_KEY` from Vercel; sign in with Google on the preview at `/` and at `/old/` on a real phone.
- [ ] After release: prod smoke green; `cutover-check.mjs` on production matches the preview; again after 24 h. Rollback trigger: any baseline URL broken, sign-in failing, or smoke red → revert (keep the kill switch).

### PR 1 follow-ups (2026-12-12)

- [x] Phone sign-in [USER]: at `/old`, Google returns to `/old` and the session is shared with `/`. At `/`, sign-in works, but from the welcome screen it lands on You, not Tonight → #883 (not a cut-over blocker).
- [x] QA fixes (a74c2dc2): missing `/assets/*` and `/old/assets/*` 404; old worker and manifest scope `/old` (Service-Worker-Allowed); debug link base-aware.
- [x] Back-button trap kept out of PR #882: fixed on `fix/back-button-sheet-history` (6e3ca3c3), but it touches the shared sheet history → #885.
- [x] New-app developer log parity with the old app → #884.
- [ ] Gemini spending cap reached (insights fail in both apps). Tabled by the user; raising the cap restores it.
- [ ] Redeploy the preview, rerun `cutover-check`, scoped Sonnet QA pass.

### PR 2 · Repository layout and legacy CI

- [x] Baseline from main at `7b291947`. Built web, then legacy, then copied design-review. Recorded 364 deploy files and 176 passing tests in the original 10-file server suite (3 skipped).
- [x] Moved the server entry, labs, shared server helpers and contract suites. Moved the previous client and its design-review tool to `legacy/`. Moved historical investigations and plans to `archive/`. Web still serves `/`; the previous client still builds under `dist/old`, and the design-review copy still lands under `dist/design-review`.
- [x] Replaced the previous app's CI suite with a build and one browser smoke check. Kept the server contract, preview, production and database jobs. Preserved the browser-free timing logic and its tests in `web/core/logic/`, since the primary reader already used it.
- [x] Local checks. Built 364 files with the same relative paths after normalizing bundle hashes. Legacy Chromium smoke passed. The moved server suite passed 245 tests (3 skipped) and the local Postgres suite passed all 35. Booted against an isolated fixture database and received 200 for full health and both labs with `ENABLE_DEV_LAB=1`; Enjoyability retained the disabled default. The current canvas viewer rebuilt byte-for-byte.
- [x] Moved the shared canvas to `design/` and pattern research to `design/research/`. Included the Explore QA review, archived Explore options and C27 as design proposals. Kept the Explore API and catalogue changes separate. The four end-of-poem alternatives from #872 are included in Archive.
- [x] Verified the moved viewer rebuilds byte-for-byte. Chromium opened both Explore tabs and showed all four end-of-poem alternatives in Archive. All 64 QA frame source files resolved, and the pattern build produced the same parsed data. Web typecheck, lint and feature-manifest checks passed.
- [x] Addressed the CodeQL findings on the Explore mocks, moved design-review files and Enjoyability Lab in a separate commit. Chromium verified both filter mockups, both animation demos, all five legacy navigation options, the mobile design-review category tabs and ID creation, and the Enjoyability table.
- [x] Revision `3634c28e` passed [all web, live and server suites](https://github.com/lesmartiepants/poetry-bil-araby/actions/runs/49080751533) and the [preview route and browser checks](https://github.com/lesmartiepants/poetry-bil-araby/actions/runs/49080993543).
- [x] [CodeQL passed](https://github.com/lesmartiepants/poetry-bil-araby/runs/151035869199) on `e49add83`.
- [x] Independent plan and standards reviews confirmed the repository map and identified the deployed Render start command and moved tooling references. Production and staging still run `node server.js`; a compatibility launcher starts `server/index.js`. Fixed the legacy smoke path filters, design importer destination and test guidance.
- [x] Reproduced the follow-after-sign-in failure with a local Supabase trace. The saved follow succeeded while the UI reused an earlier empty result. The follow now refreshes from a new read. The existing journey holds the old response until that refresh, then verifies Following and the Library entry. The local Supabase suite passed.
- [x] [PR #889](https://github.com/lesmartiepants/poetry-bil-araby/pull/889) passed the [preview routes and deployed journeys](https://github.com/lesmartiepants/poetry-bil-araby/actions/runs/49103392902) and [web, server, and Supabase jobs](https://github.com/lesmartiepants/poetry-bil-araby/actions/runs/49102458912). Independent QA in a clean checkout confirmed the README paths, byte-for-byte viewer build and both server entry points. The combined tree with the latest main passed the feature manifest check and four targeted browser journeys.
- [x] Merged as `b5c64739`. Vercel promoted that revision to the production alias and [production smoke passed](https://github.com/lesmartiepants/poetry-bil-araby/actions/runs/49105573441). The root, old reader, a poem, design review, and legal pages answered 200. Both old poem links redirected to the current reader. Render reported the merge commit live and returned 200 for full health, a poem request, and both labs. Closed #872 after confirming its four design alternatives were on main.


### PR 3 · Content pipelines

- [x] Moved the seven offline job groups into `pipelines/`. Python package paths use underscores for module imports. Repointed the legacy seed build, aligner model install, and tests. Moved the live CTC worker next to the server that uses it.
- [x] Verified the documented help commands, 16 categorization tests, the CTC protocol test, 245 server unit tests (3 skipped) and 35 seeded database tests. Isolated dry runs used only fixture Postgres and local parquet files.
- [ ] Verify CI and Vercel preview. Draft #870 and the voice optimizer branch can pick up the new paths as they integrate.
