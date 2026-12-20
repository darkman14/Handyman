#!/usr/bin/env bash
# Port check, fresh build, start the API in the background, wait until /health answers.
# Usage: ./scripts/dev-up.sh [--debug] [--yes] [--timeout <seconds>]
# Exit codes: 0 API is up, 1 port taken / build failed / API did not answer, 2 usage error.
root="$(cd "$(dirname "$0")/.." && pwd)"
command -v node >/dev/null || { echo "node is required (see docs/runlocal.md section 1)"; exit 2; }
tty=(); [ -t 0 ] && tty=(--tty)
exec node "$root/scripts/lib/dev-up.mjs" "$@" "${tty[@]}"
