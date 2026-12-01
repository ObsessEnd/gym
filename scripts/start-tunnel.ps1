# ==============================================================================
# SCRIPT KHỞI ĐỘNG NHANH SERVER NODE.JS + CLOUDFLARE REVERSE TUNNEL (1 LỆNH)
# Chạy bằng: npm run tunnel
# ==============================================================================

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

# Đọc PORT từ .env nếu có, mặc định 3000
$port = 3000
$envPath = Join-Path $projectRoot ".env"
if (Test-Path $envPath) {
    $portLine = Get-Content $envPath | Where-Object { $_ -match "^PORT\s*=\s*(\d+)" } | Select-Object -First 1
    if ($portLine -match "^PORT\s*=\s*(\d+)") {
        $port = [int]$Matches[1]
    }
}

# Tìm cloudflared trong PATH hoặc thư mục cài đặt mặc định của winget
$cloudflaredCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
$cloudflaredExe = if ($cloudflaredCmd) {
    $cloudflaredCmd.Source
} elseif (Test-Path "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe") {
    "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe"
} elseif (Test-Path "C:\Program Files (x86)\cloudflared\cloudflared.exe") {
    "C:\Program Files (x86)\cloudflared\cloudflared.exe"
} elseif (Test-Path "C:\Program Files\cloudflared\cloudflared.exe") {
    "C:\Program Files\cloudflared\cloudflared.exe"
} else {
    throw "Chua cai dat cloudflared. Hay chay: winget install Cloudflare.cloudflared"
}

Write-Host "[1/2] Khoi dong ENDGYM 3-Layer Backend tai http://localhost:$port ..." -ForegroundColor Cyan
$serverProc = Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $projectRoot -PassThru

try {
    # Doi toi da 15 giay cho toi khi /api/health phan hoi 200 OK
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $health = Invoke-RestMethod -Uri "http://localhost:$port/api/health" -TimeoutSec 2
            if ($health.success) {
                $ready = $true
                break
            }
        } catch {
            # Cho server boot xong
        }
    }

    if (-not $ready) {
        throw "May chu Node.js khong phan hoi tai http://localhost:$port/api/health"
    }

    Write-Host "[2/2] Dang mo Cloudflare Reverse Tunnel -> http://localhost:$port" -ForegroundColor Green
    Write-Host "      Copy duong link https://*.trycloudflare.com ben duoi de gui thay cham bai." -ForegroundColor Yellow
    Write-Host "      Nhan Ctrl+C de dong Tunnel va tat may chu." -ForegroundColor DarkGray

    & $cloudflaredExe tunnel --url "http://localhost:$port"
}
finally {
    if ($serverProc -and -not $serverProc.HasExited) {
        Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
        Write-Host "`nDa dung may chu Node.js (PID $($serverProc.Id))." -ForegroundColor DarkYellow
    }
}
