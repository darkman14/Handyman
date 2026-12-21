# Checks the local stack. Usage: ./scripts/dev-doctor.ps1 [--fix] [--restart-supabase] [--tries <n>] [--retry-delay <seconds>]
# Exit codes: 0 no required check failed (warnings allowed), 1 a required check failed, 2 usage error.
$root = (Resolve-Path "$PSScriptRoot/..").Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host "node is required (see docs/runlocal.md section 1)"; exit 2 }
& node "$root/scripts/lib/dev-doctor.mjs" @args
exit $LASTEXITCODE
