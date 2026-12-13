# Translation and insights

The Python optimizer samples poems and compares translation and insight prompts. The Node batch tools fill `poems.title_en`, `cached_translation`, `cached_explanation`, `cached_author_bio`, and `translated_at`. The alignment audit reads translations and can write a JSON report to disk. Stage 6 of the optimizer can update the legacy prompt when run with its write flag.

```sh
python -m pipelines.translation.run_pipeline --help
python -m pipelines.translation.01_sample_poems --help
node pipelines/translation/batch-translate-titles.js --help
node pipelines/translation/generate-poem-titles.js --help
node pipelines/translation/batch-translate.mjs --help
node pipelines/translation/bulk-retranslate.mjs --help
node pipelines/translation/check-translation-alignment.mjs --help
```

With a seeded local database, use `python -m pipelines.translation.01_sample_poems --dry-run --tier haiku` to preview the sample. For the SQL title job, `GEMINI_API_KEY=pipeline-dry-run node pipelines/translation/batch-translate-titles.js --dry-run` lists missing titles without calling Gemini. The standalone Supabase title job also has a dry run and requires the local Supabase URL and key. The full translation batch uses Gemini even with `--dry-run`; that flag skips database writes after results return. Use the CLI help checks to verify these commands without calling providers.

Review line breaks and a sample of the resulting translations before approving any [production write](../README.md#production-writes). Keep the bulk replacement command for explicitly scoped retranslation work.
