# Batch pre-generation playbook

A short, repeatable recipe for generating recitations in bulk and storing them for the app.

## The recipe (decided 2026-11-29)

- **Model:** `gemini-3.8-flash-tts`, via the Batch API (`batchGenerateContent`), at half price.
- **Request body:** exactly the following. No temperature, no systemInstruction.
  ```
  {contents:[{parts:[{text: lines.join('\n'), speech_metadata:{style: RECITATION_PERSONA}}]}],
   generationConfig:{responseModalities:['AUDIO'], speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName}}}}}
  ```
  `RECITATION_PERSONA` lives in `server/persona.js`. `lines` is the poem's lines as the app serves them.
- **Voices:** Orus with 2 takes, keeping the shorter one that passes the gates; Sulafat with 1 take.
- **Decode:** keep ONLY the WAV `data` chunk. 3.8 appends a C2PA chunk that otherwise plays as a noise spike.
- **Gates:** length (letters ÷ 3.5 s, accepted range 0.4×–2.2×), cut-off and refusal. Do NOT gate on STT "missing line".
- **Encode:** AAC m4a at 64 kbps.
- **Store:** the Supabase bucket `recitations` plus a row in `poem_audio` (poem, voice).
- **Overrides:** `pipelines/recitation/recitation-overrides.json` holds hand-picked takes. Currently that's 85954, with Iapetus in the male slot and Sulafat in the female slot.

## Steps

1. **Pick the targets.** Default is the curated set: `featured_poems` plus the poems in published `collections`, about 80. For other sets, pass a list of ids.
2. **Dry run:** `node pipelines/recitation/pregenerate-recitations.mjs --dry-run`. Check the count and a sample request body against the recipe.
3. **Trial:** `--limit 2`. This writes to production, so get the user's yes first. Listen on a phone.
4. **Full run:** same command, no limit. It is resumable and skips poem/voice pairs already stored. A batch job takes minutes to hours.
5. **Failures** are regenerated automatically, up to a retry cap. Anything still failing is listed at the end. Rerun, or leave it to on-demand.
6. **Verify:**
   - the `poem_audio` row count equals targets × voices;
   - 5 random files are m4a, play, and have no end spike;
   - the user does a phone spot-listen.

## Costs and limits (2026 prices)

- Batch output for 3.8 Flash costs $4.50 per 1M tokens, rising to $9 from 2027-01-01. Audio is ~25 tokens/s, so a 50 s poem is ≈ $0.006 per take.
- The curated 80 poems × 3 takes cost ≈ $1.50. The whole library (4,767 poems) would cost ≈ $70 and need ≈ 3.5 GB of storage, which is over Supabase's free 1 GB.
- Everything outside the batch is generated on demand and stored the first time someone plays it.

## Credentials

`node --env-file=/Users/siraj/github/poetry-bil-araby/.env`. The script needs `GEMINI_API_KEY`, `SUPABASE_PROJECT_URL` and `SUPABASE_SECRET_KEY`. Never print them.
