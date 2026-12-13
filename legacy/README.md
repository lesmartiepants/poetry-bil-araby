# Previous Poetry bil-Araby app

The legacy reader is served at `/old`. Its React entry is `src/main.jsx`, and it shares the repository's Express API. The root site and current product development live in [`web/`](../web/).

Run from the repository root.

```sh
npm --prefix legacy ci
npm run dev:legacy
```

Open <http://localhost:5173/old/>. Clear `hasSeenOnboarding` in browser storage to replay first run. Build and check the reader with the commands below.

```sh
npm run build
cd legacy
npx playwright install chromium
npm run test:e2e
```

Vercel builds `web/` first, then builds this app into `dist/old`. It copies `design-review/` to `dist/design-review` for the historical `/design-review` and `/geometric-explorer` URLs. The app's Google sign-in returns through the root callback and resumes at `/old`.
