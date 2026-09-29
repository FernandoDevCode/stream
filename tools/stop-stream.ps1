$ErrorActionPreference = "SilentlyContinue"

$RepoRoot = Split-Path $PSScriptRoot -Parent
$StateFile = Join-Path $RepoRoot ".stream-runtime-state.json"

if (-not (Test-Path $StateFile)) { exit 0 }

$state = Get-Content $StateFile -Raw | ConvertFrom-Json

if ($state.frontendPid) {
    & taskkill.exe /PID $state.frontendPid /T /F | Out-Null
}

if ($state.backendPid) {
    Stop-Process -Id $state.backendPid -Force -ErrorAction SilentlyContinue
}

if ($state.jellyfinPid) {
    Stop-Process -Id $state.jellyfinPid -Force -ErrorAction SilentlyContinue
}

Remove-Item $StateFile -Force -ErrorAction SilentlyContinue
