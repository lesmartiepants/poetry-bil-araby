---
applyTo: "web/journeys/**/*.spec.ts,legacy/e2e/**/*.spec.js"
---

# Browser journeys

Exercise the reader action and assert its visible result. Include the feature ID in the test title when the build spec assigns one. Prefer accessible roles, names and text. Wait for the expected UI state and use fixtures to exercise error and empty states.

Run web journeys with `npm --prefix web run test:journeys`. Use the [test strategy](../../docs/redesign2/TEST-STRATEGY.md) to choose mock, API, Supabase or deployed checks. The built legacy reader smoke runs with `npm --prefix legacy run test:e2e` after the legacy build.
