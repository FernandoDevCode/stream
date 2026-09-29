$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$RepoRoot = Split-Path $PSScriptRoot -Parent
$SyncScript = Join-Path $PSScriptRoot "stream-sync.ps1"
$TaskName = "Stream Auto Sync"

if (-not (Test-Path $SyncScript)) { throw "stream-sync.ps1 not found" }

Write-Host ""
Write-Host "Building the current Stream version..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $SyncScript -ForceBuild
if ($LASTEXITCODE -ne 0) { throw "Initial Stream build failed. Check stream-sync-last-error.log." }

$taskCommand = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $SyncScript + '"'

Write-Host "Installing automatic GitHub sync..." -ForegroundColor Cyan
& schtasks.exe /Create /TN $TaskName /SC MINUTE /MO 5 /TR $taskCommand /F | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not create the scheduled task." }

Write-Host ""
Write-Host "DONE." -ForegroundColor Green
Write-Host ""
Write-Host "GitHub will now be checked automatically every 5 minutes."
Write-Host "If Stream is open, the update waits until it is closed."
Write-Host "If a new version fails to build, the previous version is restored."
Write-Host ""
Read-Host "Press Enter to close"
