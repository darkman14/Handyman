#!/usr/bin/env bash
# Checks the local stack. Usage: ./scripts/dev-doctor.sh [--fix] [--restart-supabase] [--tries <n>] [--retry-delay <seconds>]
# Exit codes: 0 no required check failed (warnings allowed), 1 a required check failed, 2 usage error.
root="$(cd "$(dirname "$0")/.." && pwd)"
command -v node >/dev/null || { echo "node is required (see docs/runlocal.md section 1)"; exit 2; }
exec node "$root/scripts/lib/dev-doctor.mjs" "$@"
