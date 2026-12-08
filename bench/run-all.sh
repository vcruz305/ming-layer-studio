#!/usr/bin/env bash
# Reproduces every B4 result: bench build, preview server, vectorize benchmark, export validation, reopen checks,
# archive checks and the summaries. Writes bench/results/* and bench/examples/*. Needs /usr/bin/google-chrome.
set -euo pipefail
cd "$(dirname "$0")/.."
LOGS=bench/results/logs
mkdir -p "$LOGS"
PORT=${BENCH_PORT:-4177}

npx vite build --config bench/vite.bench.config.mjs > "$LOGS/build.log" 2>&1
# Start vite preview directly with node so the PID we kill is the server itself.
node node_modules/vite/bin/vite.js preview --config bench/vite.bench.config.mjs --port "$PORT" --strictPort > "$LOGS/preview.log" 2>&1 &
PREVIEW_PID=$!
trap 'kill "$PREVIEW_PID" 2>/dev/null || true' EXIT
for _ in $(seq 1 120); do curl -sf "http://localhost:$PORT/harness.html" > /dev/null && break; sleep 0.5; done

BENCH_ORIGIN="http://localhost:$PORT" node bench/run-vectorize.mjs > "$LOGS/vectorize.log" 2>&1
node bench/summarize-vectorize.mjs > "$LOGS/summarize-vectorize.log" 2>&1
BENCH_ORIGIN="http://localhost:$PORT" node bench/run-export.mjs > "$LOGS/export.log" 2>&1
BENCH_ORIGIN="http://localhost:$PORT" node bench/run-reopen.mjs > "$LOGS/reopen.log" 2>&1
python3 bench/check_archives.py "$PWD" > "$LOGS/check_archives.log" 2>&1
node bench/summarize-export.mjs > "$LOGS/summarize-export.log" 2>&1
echo "B4 bench complete. Summaries: bench/results/vectorize.md, bench/results/export.md"
