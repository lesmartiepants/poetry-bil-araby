# Poet metadata

Generate SQL for English poet names or regions. Transliterations emit SQL to stdout. The regions script writes a review JSON file and migration SQL. Applying those migrations would update `poets.name_en` or `poets.region`. Research on dates and biographies lives in [editorial](../../editorial/) and [data notes](../../docs/data/).

```sh
node pipelines/poets/transliterate-poets.js --help
node pipelines/poets/fill-poet-regions.mjs --help
```

Actual generation calls Gemini and reads poet rows. Use `GEMINI_API_KEY` and a test database or Supabase stack for generation. The regions script reads the database URL through `PROD_DATABASE_URL`, and accepts a local endpoint in that variable for a local run. It performs a read-only query and never applies the generated migration. Review names, regions, and unresolved cases before proposing the SQL as a [production migration](../README.md#production-writes).
