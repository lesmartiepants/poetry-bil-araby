# Tashkeel

Export poem text, apply Mishkal diacritization, postprocess, audit, and prepare a reviewed upload. The upload sets `poems.diacritized_content`. Local parquet files and resume checkpoints live in `diacritize-data/` and reports in `reports/`. The pinned Mishkal source is in the `mishkal` submodule. Draft #870 adds a source-first workflow intended for this directory.

```sh
python pipelines/tashkeel/tashkeel-pipeline.py --help
python pipelines/tashkeel/tashkeel-pipeline.py upload --help
python pipelines/tashkeel/upload-diacritized.py --help
```

For a prepared file, use `python pipelines/tashkeel/upload-diacritized.py --input "$DIACRITIZED" --dry-run`. The parquet needs `id` and `diacritized_content`. Use `export` with a seeded local database to inspect original poem rows. The separate historical `--migrate` mode can back up raw content and delete long rows. Use the schema migrations under `supabase/migrations/` for a current environment.

Review a representative set of Arabic edits and coordinate recitation regeneration before approval of any [production change](../README.md#production-writes).
