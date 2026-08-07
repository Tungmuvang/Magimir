# 1-Click Auto Push Script for MagiMir Support
$Host.UI.RawUI.WindowTitle = "1-CLICK AUTO SYNC MAGIMIR WEB"

$git = (Get-Command git -ErrorAction SilentlyContinue).Source
if (-not $git) {
    $git = (Get-ChildItem "$env:LOCALAPPDATA\GitHubDesktop" -Filter "git.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1).FullName
}

if (-not $git) {
    Write-Host "[!] KHONG TIM THAY GIT TREN MAY TINH!" -ForegroundColor Red
    Write-Host "Vui long dung phan mem GitHub Desktop de Push qua giao dien." -ForegroundColor Yellow
    Read-Host "Nhan Enter de thoat..."
    exit
}

Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host "  1-CLICK DANG BAI VIET MOI LEN MAGIMIR.TUNGMUVANG.IN" -ForegroundColor Cyan
Write-Host "=======================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "[*] Dang tu dong cap nhat bai viet moi len GitHub..." -ForegroundColor Yellow

& $git add index.html menu/ styles.css app.js _redirects auto_push.ps1 UP_BAI_MOI.bat images/ .gitignore
& $git commit -m "Auto update magimir web content"
& $git push origin main

Write-Host ""
Write-Host "=======================================================" -ForegroundColor Green
Write-Host "[OK] THANH CONG! Web magimir.tungmuvang.in da cap nhat!" -ForegroundColor Green
Write-Host "=======================================================" -ForegroundColor Green
Write-Host ""
Read-Host "Nhan Enter de thoat..."
