$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$RepoRoot = Split-Path $PSScriptRoot -Parent
$StateFile = Join-Path $RepoRoot ".stream-runtime-state.json"
$LogFile = Join-Path $RepoRoot "stream-launcher.log"
$FrontendPort = 4173
$BackendPort = 4321
$JellyfinPort = 8096

function Log {
    param([string]$Message)
    Add-Content -Path $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $Message" -Encoding UTF8
}

function Show-Error {
    param([string]$Message)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show(
            $Message,
            "Stream",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        ) | Out-Null
    } catch {}
}

function Test-Port {
    param([int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne(350, $false)) { return $false }
        $client.EndConnect($async)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Wait-Port {
    param([int]$Port, [int]$Seconds = 20)
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-Port $Port) { return $true }
        Start-Sleep -Milliseconds 250
    }
    return $false
}

function Find-JellyfinExe {
    $candidates = @(
        (Join-Path $env:ProgramFiles "Jellyfin\Server\jellyfin.exe"),
        (Join-Path $env:ProgramFiles "Jellyfin\jellyfin.exe"),
        (Join-Path $env:LOCALAPPDATA "Jellyfin\Server\jellyfin.exe")
    )

    $pf86 = [Environment]::GetEnvironmentVariable("ProgramFiles(x86)")
    if ($pf86) {
        $candidates += (Join-Path $pf86 "Jellyfin\Server\jellyfin.exe")
    }

    foreach ($path in $candidates) {
        if ($path -and (Test-Path $path)) { return $path }
    }

    return $null
}

function Ensure-Jellyfin {
    if (Test-Port $JellyfinPort) {
        Log "Jellyfin already running"
        return $null
    }

    $service = Get-Service -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match "jellyfin" -or $_.DisplayName -match "Jellyfin" } |
        Select-Object -First 1

    if ($service) {
        try {
            Start-Service -Name $service.Name -ErrorAction Stop
            if (Wait-Port $JellyfinPort 20) {
                Log "Jellyfin service started"
                return $null
            }
        } catch {
            Log "Jellyfin service could not be started"
        }
    }

    $exe = Find-JellyfinExe
    if (-not $exe) {
        throw "Jellyfin is not running and jellyfin.exe was not found automatically."
    }

    $proc = Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe -Parent) -WindowStyle Hidden -PassThru
    if (-not (Wait-Port $JellyfinPort 30)) {
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        throw "Jellyfin started but did not answer on port 8096."
    }

    Log "Jellyfin started as PID $($proc.Id)"
    return $proc.Id
}

try {
    if ((Test-Port $FrontendPort) -and (Test-Port $BackendPort)) {
        Start-Process "http://127.0.0.1:$FrontendPort"
        exit 0
    }

    $sync = Join-Path $PSScriptRoot "stream-sync.ps1"
    if (Test-Path $sync) {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File $sync
    }

    $backendExe = Join-Path $RepoRoot "bin\pelagica-backend.exe"
    if (-not (Test-Path $backendExe)) {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File $sync -ForceBuild
    }

    if (-not (Test-Path $backendExe)) {
        throw "Backend executable was not found after build."
    }

    $state = @{
        frontendPid = $null
        backendPid = $null
        jellyfinPid = $null
    }

    $state.jellyfinPid = Ensure-Jellyfin

    $ConfigDir = Join-Path $RepoRoot "config"
    $CacheDir = Join-Path $RepoRoot "cache"
    New-Item -ItemType Directory -Force -Path (Join-Path $ConfigDir "servers") | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $CacheDir "studios-db") | Out-Null

    if (-not (Test-Port $BackendPort)) {
        $env:PORT = "$BackendPort"
        $env:APP_VERSION = "4.11.1"
        $env:SERVERS_DIR = (Join-Path $ConfigDir "servers")
        $env:COLLECTOR_INSTANCE_ID_FILE = (Join-Path $ConfigDir "instance_id")
        $env:COLLECTOR_STATS_CONSENT_FILE = (Join-Path $ConfigDir "stats_consent")
        $env:COLLECTOR_STATS_CONSENT = "false"
        $env:LOG_FILE = (Join-Path $ConfigDir "pelagica.log")
        $env:STUDIOS_DB_DIR = (Join-Path $CacheDir "studios-db")
        $env:ENABLE_AUTH = "false"
        $env:LOG_LEVEL = "info"

        $backend = Start-Process -FilePath $backendExe -WorkingDirectory (Join-Path $RepoRoot "backend") -WindowStyle Hidden -PassThru
        $state.backendPid = $backend.Id

        if (-not (Wait-Port $BackendPort 15)) {
            throw "Stream backend did not answer on port 4321."
        }
    }

    if (-not (Test-Port $FrontendPort)) {
        $frontend = Start-Process -FilePath "cmd.exe" -ArgumentList @("/d", "/s", "/c", "npx --yes pnpm@10 --dir frontend preview --host 127.0.0.1 --port 4173") -WorkingDirectory $RepoRoot -WindowStyle Hidden -PassThru
        $state.frontendPid = $frontend.Id

        if (-not (Wait-Port $FrontendPort 15)) {
            throw "Stream frontend did not answer on port 4173."
        }
    }

    $state | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
    Start-Process "http://127.0.0.1:$FrontendPort"
} catch {
    Log "ERROR: $($_.Exception.Message)"
    Show-Error $_.Exception.Message
    exit 1
}
