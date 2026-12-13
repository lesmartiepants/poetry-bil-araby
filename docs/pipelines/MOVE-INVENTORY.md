# Content pipeline move inventory

Inventory started on `7b291947`. The pipeline branch starts from the merged repository layout at `b5c64739`. The table records original paths for branches that need to rebase. Current commands and verification are in the [pipeline index](../../pipelines/README.md).

| Destination under `pipelines/` | Current entry points and supporting files | Writes and verification |
| --- | --- | --- |
| `corpus_curation/` | `poetry_quality_and_curation/retriever_and_quality_curator/` orchestrator, numbered steps, and `parallel_score.py`. `scripts/generate-poem-pool.js` builds the seed artifact. | Import writes `poems`, `poets`, `themes`. Check the orchestrator's `--help` and use fixture inputs for import dry run. The seed generator reads the database and is called by the root `prebuild` hook. |
| `categorization/` | `poetry_quality_and_curation/categorization/` with `classify_poems.py`, `import_categories.py`, `run_v4_tagging.py`, tests and audit material. | Import updates `poems` and replaces rows in `poem_categories`. Classification and import each have a dry run. The V4 runner can apply the categorization migration and run classification/import, so verify it with `--help`. |
| `translation/` | `poetry_quality_and_curation/translation_and_insight_optimizer/`, `scripts/batch-translate.mjs`, `batch-translate-titles.js`, `bulk-retranslate.mjs`, `generate-poem-titles.js`, `check-translation-alignment.mjs`. | Bulk jobs write translation, explanation, bio, and English title fields on `poems`. The optimizer runs separately. `batch-translate.mjs` skips writes in dry run but still uses Gemini. Verify its documented dry run with fixtures or an intercepted provider. |
| `tashkeel/` | `scripts/tashkeel-pipeline.py` and its batch, postprocess, audit, report and upload scripts, requirements, Mishkal, plus PR #870 when available. | Upload writes `poems.diacritized_content`. Its separate migration path can update `poems.raw_content` and delete long poems. Verify help and the upload dry run separately. The uploader's `--migrate` branch runs before the dry-run check in the upload function. |
| `recitation/` | `scripts/pregenerate-recitations.mjs`, `recitation-overrides.json`, and `voice-optimization/` after the optimizer branch lands. | Writes `poem_audio` and objects in the `recitations` bucket through the server store. The dry run uses read-only queries. Preserve the overrides path and resumable batch state behavior. |
| `word_alignment/` | `scripts/backfill-word-alignment.mjs`, `align-long.mjs`, `align-parity.mjs`, `fetch-aligner-model.mjs`. | Backfill writes `poem_audio.word_alignment`, conditioned on poem ID, voice and object path. The backfill dry run still requires local DB and Supabase project URL configuration. Keep the alignment queue and runtime model integrations in `server/`. |
| `poets/` | `scripts/fill-poet-regions.mjs`, `transliterate-poets.js`. Link the editorial research from the pipeline when it lands. | The scripts generate SQL for `poets.region` and poet transliteration. They read external services and call Gemini. Add or document an offline fixture path before counting either as dry-run verified. |

## Move dependencies

- `server/index.js` imports `resolveProfile` and `curationSql` from `curation.js`. Keep that runtime logic available to the API when moving the offline corpus jobs.
- Repoint the seed generator's `prebuild` caller and keep its output at `legacy/src/data/seed-poems.json`. Check package scripts, workflow paths, runtime imports, tests and relative references for each move.
- Reconcile the final tashkeel file list with draft #870 and the voice inventory with `claude/voice-optimizer-loop` before moving those two groups. Check the Mishkal submodule path and path-derived caches before moving them.
- The live CTC worker is still under `archive/investigations/live-word-sync-poc/ctc-worker/`. Move the runtime worker next to the alignment service and update the Docker build and the service together.
- Confirm which existing entry points accept local database configuration and resolve import-time dependencies. A documented dry-run flag alone does not establish that a command avoids external calls.
- Keep production credentials unset during verification. Record the final write targets, including changes introduced by the pending branches, in the PR 3 pipeline index.

## Verification so far

The following help commands exited successfully on the baseline.

```sh
python3 -m poetry_quality_and_curation.retriever_and_quality_curator.run_pipeline --help
python3 -m poetry_quality_and_curation.translation_and_insight_optimizer.run_pipeline --help
python3 scripts/tashkeel-pipeline.py --help
```

After the move, the seven pipeline README help blocks ran from their new paths. A disposable Postgres database and fixture parquets verified curation import, classification, century derivation, translation sampling and title listing, tashkeel upload, recitation planning, and word-alignment planning in dry-run mode. No providers or production credentials were needed for those checks.
