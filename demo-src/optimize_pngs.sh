#!/usr/bin/env bash
# Lossless PNG recompression for one bundled demo: optipng -o5, then zopflipng (keep the smaller file).
# Pixels are unchanged (verify with a decode comparison if in doubt). Usage: bash demo-src/optimize_pngs.sh <demo-id> [file ...]
set -euo pipefail
ID="$1"; shift
DIR="$(cd "$(dirname "$0")/.." && pwd)/public/demos/$ID"
cd "$DIR"
if [ "$#" -eq 0 ]; then set -- source.png composite.png layers/*.png; fi
TMP="$(mktemp -t zopf.XXXXXX.png)"
for f in "$@"; do
  [ -f "$f" ] || continue
  optipng -q -o5 -strip all "$f"
  if command -v zopflipng >/dev/null 2>&1; then
    zopflipng -y --iterations=4 --filters=01234mepb "$f" "$TMP" >/dev/null 2>&1 || { echo "zopfli failed: $f" >&2; continue; }
    if [ "$(stat -c %s "$TMP")" -lt "$(stat -c %s "$f")" ]; then mv "$TMP" "$f"; else rm -f "$TMP"; fi
  fi
  echo "$f $(stat -c %s "$f")"
done
rm -f "$TMP"
