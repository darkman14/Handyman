# Who owns a port; stop it after confirmation. Usage: ./scripts/dev-port.ps1 5080 [--yes]
# Exit codes: 0 port free or stopped, 1 not stopped, 2 usage error.
$root = (Resolve-Path "$PSScriptRoot/..").Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host "node is required (see docs/runlocal.md section 1)"; exit 2 }
$extra = @(); if (-not [Console]::IsInputRedirected) { $extra = @("--tty") }
& node "$root/scripts/lib/dev-port.mjs" @args @extra
exit $LASTEXITCODE
