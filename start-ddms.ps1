param(
    [switch]$Rebuild,
    [switch]$NoTunnel
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$python = Join-Path $backend ".venv\Scripts\python.exe"
$nodeModules = Join-Path $frontend "node_modules"
$buildId = Join-Path $frontend ".next\BUILD_ID"
$cloudflaredLocal = Join-Path $root "tools\cloudflared.exe"

Write-Host ""
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  Digital Duty Monitoring System - Smart Launcher" -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Sanity checks
if (-not (Test-Path -LiteralPath $python)) {
    Write-Host "[ERROR] Backend virtual env missing at: $python" -ForegroundColor Red
    Write-Host "Run: cd backend; python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements.txt"
    exit 1
}
if (-not (Test-Path -LiteralPath $nodeModules)) {
    Write-Host "[INFO] Installing frontend dependencies..." -ForegroundColor Yellow
    npm --prefix $frontend install
    if ($LASTEXITCODE -ne 0) { exit 1 }
}

function Test-UrlOk([string]$Url) {
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
        return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400)
    } catch {
        return $false
    }
}

# 2. Start Backend only if not already healthy
if (Test-UrlOk "http://127.0.0.1:8000/api/v1/health") {
    Write-Host "[OK] Backend API already running on http://127.0.0.1:8000" -ForegroundColor Green
} else {
    Write-Host "[1/3] Starting FastAPI Backend..." -ForegroundColor Yellow
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "& { Set-Location -LiteralPath '$backend'; & '$python' -m uvicorn app.main:app --host 127.0.0.1 --port 8000 }"
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        if (Test-UrlOk "http://127.0.0.1:8000/api/v1/health") {
            $ready = $true
            break
        }
    }
    if (-not $ready) {
        Write-Host "[ERROR] Backend did not respond on http://127.0.0.1:8000/api/v1/health. Check the backend window for errors." -ForegroundColor Red
        exit 1
    }
    Write-Host "[OK] Backend API is healthy!" -ForegroundColor Green
}

# 3. Build Frontend if missing or -Rebuild requested (cleans .next first to avoid OneDrive EINVAL)
if ($Rebuild -or -not (Test-Path -LiteralPath $buildId)) {
    Write-Host "[2/3] Building optimized production frontend..." -ForegroundColor Yellow
    $nextDir = Join-Path $frontend ".next"
    if (Test-Path -LiteralPath $nextDir) {
        Remove-Item -LiteralPath $nextDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    npm --prefix $frontend run build
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] Frontend production build failed." -ForegroundColor Red
        exit 1
    }
    Write-Host "[OK] Frontend production build ready!" -ForegroundColor Green
} else {
    Write-Host "[OK] Frontend production build already present (use -Rebuild to rebuild)." -ForegroundColor Green
}

# 4. Start Frontend production server only if not already running
if (Test-UrlOk "http://127.0.0.1:3000/login") {
    Write-Host "[OK] Frontend already running on http://localhost:3000" -ForegroundColor Green
} else {
    Write-Host "[3/3] Starting Production Next.js Frontend..." -ForegroundColor Yellow
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "& { Set-Location -LiteralPath '$frontend'; npm run start -- -H 0.0.0.0 -p 3000 }"
    $frontReady = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        if (Test-UrlOk "http://127.0.0.1:3000/login") {
            $frontReady = $true
            break
        }
    }
    if (-not $frontReady) {
        Write-Host "[ERROR] Frontend did not respond on http://localhost:3000/login. Check the frontend window for errors." -ForegroundColor Red
        exit 1
    }
    Write-Host "[OK] Frontend is live!" -ForegroundColor Green
}

# 5. Print local URLs
$wifiIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.InterfaceAlias -notmatch "Loopback|vEthernet" -and $_.IPAddress -notlike "169.254.*" } |
    Select-Object -First 1 -ExpandProperty IPAddress)

Write-Host ""
Write-Host "-----------------------------------------------------" -ForegroundColor Green
Write-Host "  Laptop URL        : http://localhost:3000" -ForegroundColor White
if ($wifiIp) {
    Write-Host "  Same Wi-Fi Mobile : http://${wifiIp}:3000" -ForegroundColor White
}
Write-Host "  Backend API Health: http://127.0.0.1:8000/api/v1/health" -ForegroundColor Gray
Write-Host "-----------------------------------------------------" -ForegroundColor Green

# 6. Start Cloudflare HTTPS Tunnel (works on Laptop + Mobile anywhere + PWA Install)
if (-not $NoTunnel) {
    $cfBin = $null
    if (Test-Path -LiteralPath $cloudflaredLocal) {
        $cfBin = $cloudflaredLocal
    } elseif (Get-Command cloudflared -ErrorAction SilentlyContinue) {
        $cfBin = (Get-Command cloudflared).Source
    }

    if ($cfBin) {
        Write-Host ""
        Write-Host "Starting fast Cloudflare HTTPS link (for Laptop & Mobile anywhere)..." -ForegroundColor Cyan
        Write-Host "Keep this window open while using the public link." -ForegroundColor Gray
        Write-Host ""
        & $cfBin tunnel --url http://127.0.0.1:3000 --no-autoupdate
    } else {
        Write-Host ""
        Write-Host "[INFO] cloudflared not found locally. Download to tools\cloudflared.exe for public HTTPS mobile access." -ForegroundColor Yellow
        Write-Host "Download: https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -ForegroundColor Gray
    }
}
