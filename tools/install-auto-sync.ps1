$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$RepoRoot = Split-Path $PSScriptRoot -Parent
$SyncScript = Join-Path $PSScriptRoot "stream-sync.ps1"
$StartScript = Join-Path $PSScriptRoot "start-stream.ps1"
$StopScript = Join-Path $PSScriptRoot "stop-stream.ps1"
$TaskName = "Stream Auto Sync"

if (-not (Test-Path $SyncScript)) { throw "stream-sync.ps1 not found" }
if (-not (Test-Path $StartScript)) { throw "start-stream.ps1 not found" }
if (-not (Test-Path $StopScript)) { throw "stop-stream.ps1 not found" }

Write-Host ""
Write-Host "Building the current Stream version..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $SyncScript -ForceBuild
if ($LASTEXITCODE -ne 0) {
    throw "Initial Stream build failed. Check stream-sync-last-error.log."
}

$taskCommand = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $SyncScript + '"'

Write-Host "Installing automatic GitHub sync..." -ForegroundColor Cyan
& schtasks.exe /Create /TN $TaskName /SC MINUTE /MO 5 /TR $taskCommand /F | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Could not create the scheduled task."
}

Write-Host "Creating desktop shortcuts..." -ForegroundColor Cyan

$desktop = [Environment]::GetFolderPath("Desktop")
$shell = New-Object -ComObject WScript.Shell
$psExe = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"

$openShortcut = $shell.CreateShortcut((Join-Path $desktop "Stream.lnk"))
$openShortcut.TargetPath = $psExe
$openShortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $StartScript + '"'
$openShortcut.WorkingDirectory = $RepoRoot
$openShortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,220"
$openShortcut.Save()

$stopShortcut = $shell.CreateShortcut((Join-Path $desktop "Encerrar Stream.lnk"))
$stopShortcut.TargetPath = $psExe
$stopShortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $StopScript + '"'
$stopShortcut.WorkingDirectory = $RepoRoot
$stopShortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,131"
$stopShortcut.Save()

Write-Host ""
Write-Host "DONE." -ForegroundColor Green
Write-Host ""
Write-Host "From now on:" -ForegroundColor White
Write-Host "- Stream checks GitHub automatically every 5 minutes."
Write-Host "- The Stream desktop shortcut opens Jellyfin + Stream with no CMD window."
Write-Host "- Encerrar Stream closes the local processes started by the launcher."
Write-Host "- If Stream is open, repository updates wait until it is closed."
Write-Host "- If a new version fails to build, the previous version is restored."
Write-Host ""
Read-Host "Press Enter to close"
