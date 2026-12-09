# Recitation word alignment

The API sends the finished AAC file's decoded mono PCM and the exact displayed Arabic lines to a warm Python worker. The worker uses the Arabic Wav2Vec2 model and acoustic evidence threshold from the read-along pilot. Null word starts represent untrusted cues. Times are seconds on the recording's playback clock.

Apply the `20261130000000_redesign2_recitation_word_alignment.sql` migration before deploying the API. Build the worker from the repository root with `docker build -f server/word-alignment/Dockerfile .`. Set the same `RECITATION_ALIGNER_TOKEN` on the worker and API. Set `RECITATION_ALIGNER_URL` on the API to the worker's private origin (or a TLS endpoint). Probe `GET /health` after the model loads. `CTC_MODEL` can point to a local model snapshot. Production resource sizing should be checked with a long take before enabling traffic. The worker accepts one alignment at a time. Overlapping acoustic windows keep inference memory bounded while forced alignment still spans the whole recording. Set `CTC_THREADS` to the worker's CPU allocation. The API waits up to 30 seconds for a response by default, tunable through `RECITATION_ALIGNER_TIMEOUT_MS`. Takes above 180 seconds (this worker's own limit; the in-process aligner has no fixed cap, see `server/word-alignment-budget.js`), a busy or unavailable worker, and unusable timings fall back to verse highlighting. With no worker configured the current verse-only behavior continues.

For the batch job, call `alignRecitation({ audio, lines, duration })` in `server/word-alignment.js` on the selected delivery m4a and pass the result as `alignment` to `store.put`. Use the same `splitLines` and displayed Arabic source as the reader. For existing objects, align the current m4a rather than regenerating it. Write only `word_alignment` and condition that update on the same `poem_id`, `voice`, and object `path` you aligned. Only write cues for legacy mutable paths after other writers have moved to revisioned paths. Preserve existing `line_starts` as a fallback. Alignment is independent of take selection.

## Rollback path

The API now aligns in-process (`server/word-alignment-local.js`, FastConformer Quran int8, Gemini 3.5 Transcribe as the
fallback). This worker is only used with `RECITATION_ALIGNER=worker` (or when neither the model nor `RECITATION_ALIGNER=local|gemini`
applies and `RECITATION_ALIGNER_URL` is set). Its `arabic-ctc-v1` cues keep serving.
