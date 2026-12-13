---
applyTo: "server/test/**/*.test.js,web/core/**/*.test.{js,ts}"
---

Check API contract behavior in the server suite and precise pure-logic behavior in the web core suite. Cover interactions in Playwright journeys under `web/journeys/`. Use the local fixture database for SQL-backed contract checks.
