param([switch]$ForceBuild)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$RepoRoot = Split-Path $PSScriptRoot -Parent
$LogFile = Join-Path $RepoRoot "stream-sync.log"
$BuildStampFile = Join-Path $RepoRoot ".stream-built-commit"
$FrontendPort = 4173
$BackendPort = 4321

function Log {
    param([string]$Message)
    Add-Content -Path $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $Message" -Encoding UTF8
}

function Test-Port {
    param([int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        if (-not $async.AsyncWaitHandle.WaitOne(300, $false)) { return $false }
        $client.EndConnect($async)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Run-Hidden {
    param([string]$Command, [string]$WorkingDirectory)

    $out = Join-Path $RepoRoot "stream-sync-last-output.log"
    $err = Join-Path $RepoRoot "stream-sync-last-error.log"

    $proc = Start-Process -FilePath "cmd.exe" -ArgumentList @("/d", "/s", "/c", $Command) -WorkingDirectory $WorkingDirectory -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
    return $proc.ExitCode
}

function Build-Stream {
    Log "Installing dependencies"
    $code = Run-Hidden -Command "npx --yes pnpm@10 install --frozen-lockfile" -WorkingDirectory $RepoRoot
    if ($code -ne 0) { throw "pnpm install failed" }

    Log "Building frontend"
    $code = Run-Hidden -Command "npx --yes pnpm@10 --filter pelagica build" -WorkingDirectory $RepoRoot
    if ($code -ne 0) { throw "frontend build failed" }

    $binDir = Join-Path $RepoRoot "bin"
    New-Item -ItemType Directory -Force -Path $binDir | Out-Null
    $backendExe = Join-Path $binDir "pelagica-backend.exe"
    $goCommand = 'go build -o "' + $backendExe + '" .'

    Log "Building backend"
    $code = Run-Hidden -Command $goCommand -WorkingDirectory (Join-Path $RepoRoot "backend")
    if ($code -ne 0) { throw "backend build failed" }
}

try {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "git not found" }
    if (-not (Test-Path (Join-Path $RepoRoot ".git"))) { throw "not a git repository: $RepoRoot" }

    if (-not $ForceBuild -and ((Test-Port $FrontendPort) -or (Test-Port $BackendPort))) {
        Log "Stream is running; update postponed"
        exit 0
    }

    $dirty = & git -C $RepoRoot status --porcelain
    if (-not [string]::IsNullOrWhiteSpace([string]$dirty)) {
        Log "Update blocked because local tracked files were changed"
        exit 0
    }

    & git -C $RepoRoot fetch origin main --quiet
    if ($LASTEXITCODE -ne 0) { throw "git fetch failed" }

    $local = ([string](& git -C $RepoRoot rev-parse HEAD)).Trim()
    $remote = ([string](& git -C $RepoRoot rev-parse origin/main)).Trim()
    $changed = $local -ne $remote

    $frontendReady = Test-Path (Join-Path $RepoRoot "frontend\dist\index.html")
    $backendReady = Test-Path (Join-Path $RepoRoot "bin\pelagica-backend.exe")
    $builtCommit = ""
    if (Test-Path $BuildStampFile) {
        $builtCommit = ([string](Get-Content $BuildStampFile -Raw)).Trim()
    }

    $needsBuild = (
        $ForceBuild -or
        $changed -or
        -not $frontendReady -or
        -not $backendReady -or
        $builtCommit -ne $remote
    )

    if (-not $needsBuild) {
        Log "Already current and built at $local"
        exit 0
    }

    $oldCommit = $local

    if ($changed) {
        Log "Updating $local -> $remote"
        & git -C $RepoRoot reset --hard origin/main | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "git reset failed" }
    }

    try {
        Build-Stream
        $head = ([string](& git -C $RepoRoot rev-parse HEAD)).Trim()
        Set-Content -Path $BuildStampFile -Value $head -Encoding ASCII
        Log "Stream ready at $head"
    } catch {
        if ($changed) {
            Log "Build failed on new commit; rolling back to $oldCommit"
            & git -C $RepoRoot reset --hard $oldCommit | Out-Null
            try {
                Build-Stream
                Set-Content -Path $BuildStampFile -Value $oldCommit -Encoding ASCII
                Log "Previous version restored successfully"
            } catch {
                Log "Rollback build also failed: $($_.Exception.Message)"
            }
        }
        throw
    }
} catch {
    Log "ERROR: $($_.Exception.Message)"
    exit 1
}
