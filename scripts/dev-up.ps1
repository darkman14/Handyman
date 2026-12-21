# Port check, fresh build, start the API in the background, wait until /health answers.
# Usage: ./scripts/dev-up.ps1 [--debug] [--yes] [--timeout <seconds>]
# Exit codes: 0 API is up, 1 port taken / build failed / API did not answer, 2 usage error.
$root = (Resolve-Path "$PSScriptRoot/..").Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host "node is required (see docs/runlocal.md section 1)"; exit 2 }
$extra = @(); if (-not [Console]::IsInputRedirected) { $extra = @("--tty") }
& node "$root/scripts/lib/dev-up.mjs" @args @extra
exit $LASTEXITCODE
