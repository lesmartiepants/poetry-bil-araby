# voice-optimization

Local experiments for choosing the recitation voice and model. No production writes. Audio and the large preview page are not tracked (see `.gitignore`); they live on disk in the main checkout.

Credentials: every script reads `GEMINI_API_KEY` from the environment only. Run with
`node --env-file=/Users/siraj/github/poetry-bil-araby/.env <script>`. Never print the key.

## audition-2026-11-25/

The original voice audition (25 Nov), kept so it survives `/tmp` cleaning.

- `generate.mjs`: poem 86021 (4 lines) in every shortlisted voice. `more/generate-all.mjs`: four excerpts (85909, 69720, 46151, 85954) in all voices. `build.py`, `more/build.py`, `audition-template.html`: build the self-contained `recitation-voice-preview.html`. `more/audit.py`, `test*.mjs`: checks and probes. `live-style/`: the same audition with the Live persona as style.
- `*.json` next to each clip: voice, model, duration, usage.
- Model `gemini-3.8-flash-tts`, `POST /api/ai/<model>/generateContent` on the production proxy (it forwards the body unchanged to `https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`).
- Body: `{contents:[{parts:[{text: lines.join('\n'), speech_metadata:{style}}]}], generationConfig:{responseModalities:['AUDIO'], speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName}}}}}`. No temperature, no systemInstruction. Style for 86021 is the REST delivery line without "اقرأ" and "النص للتلاوة:"; for the excerpts it is the full `LIVE_SYSTEM_INSTRUCTION` (identical to `RECITATION_PERSONA` in `server/persona.js`).
- The scripts import from an old worktree path; edit `here`/`repo` to run them again.

## tts-lab/

- `tts-lab.mjs` (`node --env-file=... voice-optimization/tts-lab/tts-lab.mjs poems|side|stt|batch|live|live38|encode|qa|page`): 2.5 Flash, 3.8 Flash and 3.8 Flash-Lite side by side, batch, Live API, ffmpeg encodes, QA, listening page `index.html`. `poems` runs a read-only `supabase db query --linked` from the repo root. Needs ffmpeg. Endpoints: 2.5 uses `generateContent` with the persona inlined as reading directions; 3.8 uses `POST /v1beta/interactions` with `annotations[].speech_metadata.style`; Live uses the `BidiGenerateContent` WebSocket (`gemini-3.1-flash-live-preview`, `gemini-3.8-live`). Batch uses `models/<m>:batchGenerateContent`. Voice Enceladus.
- `tts-reproduce.mjs` (`node --env-file=... voice-optimization/tts-lab/tts-reproduce.mjs [gen|stt|qa|page]`): re-runs the 25 Nov recipe on 3.8 Flash and Flash-Lite directly against `generateContent` and writes `reproduce.html`. Styles are read from the preview page's embedded JSON.
- Output (`index.html`, `reproduce.html`, `results*.json`, `repro.json`, `wav/`, `m4a*/`, `opus*/`, `repro/`) is written to `/Users/siraj/github/poetry-bil-araby/voice-optimization/tts-lab/` in the main checkout (override with `TTS_LAB_OUT`). JSON and HTML under 5 MB are tracked (copied into the branch); audio is ignored. Open `index.html` and `reproduce.html` there.
