# Poetry bil-Araby

Poetry bil-Araby is a bilingual Arabic poetry reader with recitation, reading journeys, discovery, and a personal library.

## Repository map

| Path                       | What lives there                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`web/`](web/)             | Primary React app at `/`. Routes are in [`web/src/app/`](web/src/app/); product areas are in [`web/src/features/`](web/src/features/).                 |
| [`web/core/`](web/core/)   | Browser-independent logic and the typed [app API contract](web/core/api/contract.ts).                                                                  |
| [`server/`](server/)       | Express entry point, [`/api/v2` routes](server/redesign2.js), recitation, word alignment and labs. Vercel's link preview handler is in [`api/`](api/). |
| [`supabase/`](supabase/)   | Schema migrations, database rules and fabricated development fixtures.                                                                                 |
| [`design/`](design/)       | Current design canvas and viewer. The [build spec](docs/redesign2/BUILD-SPEC.md) maps frames to features.                                              |
| [`legacy/`](legacy/)       | Previous web app at `/old` and its design-review pages.                                                                                                |
| [`editorial/`](editorial/) | Corpus research, selections and editorial plans.                                                                                                       |
| [`pipelines/`](pipelines/) | Offline jobs for scoring and curation, categorization, translation, tashkeel, recitation, alignment and poet metadata.                                 |
| [`archive/`](archive/)     | Prior investigations, experiments and planning notes.                                                                                                  |

## Run locally

Use Node 22 and npm. Install dependencies in the root and web packages.

```sh
npm ci
npm --prefix web ci
npm run dev
```

Open <http://localhost:5180>. To exercise the real API, start PostgreSQL and load the local fixtures. Run the API in a second terminal.

```sh
npm run db:setup
npm run db:seed
DATABASE_URL=postgresql://localhost:5432/qafiyah npm run dev:server
```

The API listens on port 3001. `/api/health` checks the process and `/api/health/full` checks PostgreSQL. Web development proxies `/api` to that server. See [deployment and environment setup](docs/DEPLOYMENT.md) for Supabase, production services, and server-side Gemini configuration.

## Verify a change

Use [reader journeys and the server contract](docs/redesign2/TEST-STRATEGY.md) to verify behavior. Run the checks for each surface affected by a change.

```sh
npm --prefix web test
npm --prefix web run test:journeys
npm run test:run
TEST_DATABASE_URL=postgresql://localhost:5432/qafiyah npm run test:db
```

Install Chromium with `cd web && npx playwright install chromium` before running journeys. The legacy app has one built-site reader smoke check. Its [run instructions](legacy/README.md) are separate. GitHub runs read-only checks against Vercel previews and production.

Follow routing, API and release verification in the [worklog](docs/redesign2/WORKLOG.md).
