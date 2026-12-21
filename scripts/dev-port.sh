#!/usr/bin/env bash
# Who owns a port; stop it after confirmation. Usage: ./scripts/dev-port.sh 5080 [--yes]
# Exit codes: 0 port free or stopped, 1 not stopped, 2 usage error.
root="$(cd "$(dirname "$0")/.." && pwd)"
command -v node >/dev/null || { echo "node is required (see docs/runlocal.md section 1)"; exit 2; }
tty=(); [ -t 0 ] && tty=(--tty)
exec node "$root/scripts/lib/dev-port.mjs" "$@" "${tty[@]}"
