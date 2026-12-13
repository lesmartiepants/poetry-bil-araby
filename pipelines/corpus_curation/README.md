# Corpus curation

Download and normalize Diwan records, score and recalibrate the candidate corpus, select poems, then import. The importer writes quality scores and new entries to `poems` and can create `poets` and `themes`. Numbered scripts are the reusable stages. Historical scoring programs and logs are in `experiments/`, reports are in `reports/`, and working parquet files are in `data/`.

```sh
python -m pipelines.corpus_curation.run_pipeline --help
python -m pipelines.corpus_curation.05_import_poems --help
node pipelines/corpus_curation/generate-poem-pool.js --help
```

To validate a prepared parquet, run `python -m pipelines.corpus_curation.05_import_poems --input "$SELECTION" --dry-run`. The file needs `poem_id`, `source`, and `quality_score`. For a fixture containing only existing poems, add `--scores-only`. A full run downloads material and calls scoring models. Keep its data and provider credentials local until you're ready for a [reviewed production import](../README.md#production-writes).

The seed generator runs in the root `prebuild` hook. It reads poems and writes the legacy site's bundled `legacy/src/data/seed-poems.json`. With no database configured, it uses the checked-in seed.
