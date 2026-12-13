# Content pipelines

Run these jobs from the repository root. They prepare or update the poetry catalog in batches. Live recitation, alignment, and requests from the reader are handled by [the server](../server/).

| Pipeline                            | Database write targets                                                                          | Last verification                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [Corpus curation](corpus_curation/) | `poems`, `poets`, `themes`                                                                      | 2026-12-13 · CLI and fixture import dry run               |
| [Categorization](categorization/)   | `poems`, `poem_categories`. The migration initializes the category tables and vocabularies.     | 2026-12-13 · CLI, local read-only runs, and 16 unit tests |
| [Translation](translation/)         | `poems` translation, explanation, cached bio, and English title fields                          | 2026-12-13 · CLI, local sampling and title dry runs       |
| [Tashkeel](tashkeel/)               | `poems.diacritized_content`. Historical migration also backs up raw text and removes long rows. | 2026-12-13 · CLI and fixture upload dry run               |
| [Recitation](recitation/)           | `poem_audio` and the `recitations` Storage bucket                                               | 2026-12-13 · CLI and local plan                           |
| [Word alignment](word_alignment/)   | `poem_audio.word_alignment`                                                                     | 2026-12-13 · CLI and local plan                           |
| [Poet metadata](poets/)             | Reviewable SQL for `poets.name_en` and `poets.region`. Dates and bios have recorded migrations. | 2026-12-13 · CLI verified                                 |

The verification dates describe this repository move. Historical production runs and decisions are recorded in [editorial](../editorial/), [the data notes](../docs/data/), [the voice playbook](../docs/voice/BATCH-PLAYBOOK.md), and the reports and experiments alongside the relevant pipelines.

## Run against fixtures

Use Python 3.12 in a virtual environment and install the relevant pipeline's `requirements.txt`. Install root npm dependencies for the Node commands. Set `DATABASE_URL` to a local database seeded with `npm run db:setup` and `npm run db:seed`. Keep `PROD_DATABASE_URL` unset during local verification. Translation and classification commands that still call a model are identified in their READMEs.

## Production writes

- Use the approved `PROD_DATABASE_URL` for production writes. Jobs that support `--db-env` select it explicitly. Reserve `DATABASE_URL` for local work. For SQL-generating jobs and older write tools that only read `DATABASE_URL`, prepare a reviewed migration for production.
- Run a dry run or review the proposed changes first. Confirm the write with the user. Use `GEMINI_API_KEY` for jobs calling Gemini.
- With the transaction pooler, scope settings to the transaction with `SET LOCAL`. Verify counts and representative rows after the write, then record the run with its inputs and result.
- Keep credentials, local parquet exports, and resume state out of Git.

## Updating branches after the move

Python modules now start with `pipelines.`. Bulk scripts moved from root `scripts/` into their named pipeline. Keep new tashkeel work under `tashkeel/` and voice optimization work under `recitation/`. The active API and aligner workers belong under `server/`. See the [move inventory](../docs/pipelines/MOVE-INVENTORY.md) for original paths.
