#!/usr/bin/env bash
# Round 3: runs arms 1-5 (and the Flash-Lite arm 6 if it is not done yet), then builds the ship review page.
# Safe to re-run: takes already in runs/A-r3/manifest.json are skipped, and a submitted batch job is resumed
# from runs/A-r3/batch.json instead of being submitted twice.
#
#   bash voice-optimization/optimizer/run-round3.sh
#
# Needs GEMINI_API_KEY in the env file (default: the main checkout's .env). The key is never printed.
# Arms (all gemini-3.8-flash-tts, baseline style, temperature unset unless stated):
#   1 enc    Enceladus x 8 poems x 2 takes            16 calls
#   2 sul    Sulafat   x 8 x 1                         8 calls
#   3 aut    Autonoe   x 8 x 1                         8 calls
#   4 enc01  Enceladus, temperature 0.1, poems 19081 and 62403, x 2 takes   4 calls
#   5 batch  Enceladus x 8 x 1 via batchGenerateContent, body identical to arm 1   8 batch requests
#   6 lite   gemini-3.8-flash-lite-tts, Enceladus x 8 x 1 (already run; skipped when done)
# Flash budget: 36 REST + 8 batch = 44 of the 80/day ceiling, plus retries (REST is capped at 46 calls).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-/Users/siraj/github/poetry-bil-araby/.env}"
ARMS="$HERE/candidates/round3-arms.json"
POEMS="$HERE/candidates/round3-poems.json"
IDS="86021,19081,62403,45284,87421,87520,86339,89253"

# keep the machine awake: earlier rounds stalled when macOS throttled a background node
RUN=(node "--env-file=$ENV_FILE")
if command -v caffeinate >/dev/null 2>&1; then RUN=(caffeinate -i node "--env-file=$ENV_FILE"); fi

echo "== arms 1-4 and 6 (REST) =="
"${RUN[@]}" "$HERE/loop.mjs" --track A --round 3 --candidates "$ARMS" \
  --poems "$IDS" --poems-file "$POEMS" --takes 1 --max-calls 46

echo "== arm 5: batch parity (polls every 3 min, up to 2 h) =="
"${RUN[@]}" "$HERE/batch.mjs" --round 3 --candidates "$ARMS" --poems-file "$POEMS" --max-wait-min 120 --poll-sec 180 \
  || echo "batch step did not finish (exit $?): re-run this script to resume; building the review from what exists"

echo "== review page =="
node "$HERE/build-review.mjs" --track A --round 3 --mode ship --poems-file "$POEMS"
echo "Open: http://127.0.0.1:8765/optimizer/runs/A-r3/review.html (python3 -m http.server 8765 --bind 127.0.0.1, run from the main checkout voice-optimization/)"
