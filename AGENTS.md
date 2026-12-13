# AGENTS.md

- Start at [README.md](README.md) for the repository map and setup commands.
- The live React app is in `web/`. Keep the app → features → components → design system → core boundaries enforced by its lint config. The typed app API is in `web/core/api/contract.ts`.
- Express starts at `server/index.js`; `server/redesign2.js` defines the `/api/v2` routes. Keep server regression tests in `server/test/`.
- `legacy/` supplies `/old`. Develop reader features in `web/` and check both clients when changing shared behavior.
- Exercise reader journeys and the API contract for regressions. Keep pure-logic unit tests for cases a journey cannot pin down.
- In Cursor Cloud, run the web app and API in separate tmux sessions when you need independent logs. Use `npm --prefix web run dev -- --host 0.0.0.0` and `npm run dev:server`.
- `/api/health` only checks the process. Use `/api/health/full` to check the database. Discover, search, and design-review endpoints need Postgres.
- AI, insight, and TTS proxy routes use the server's `GEMINI_API_KEY`. For legacy first-run smoke testing, clear `hasSeenOnboarding` in the browser profile.
