@echo off
title 1-CLICK AUTO SYNC MAGIMIR WEB
cls

echo =======================================================
echo   1-CLICK DANG BAI VIET MOI LEN MAGIMIR SUPPORT
echo =======================================================
echo.

where git >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] CHUA TIM THAY GIT TREN MAY TINH!
    echo.
    echo Vui long tai & cai dat Git (10 sec):
    echo 👉 https://git-scm.com/download/win
    echo.
    echo Hoac tai GitHub Desktop (Nut bam 1-Click):
    echo 👉 https://desktop.github.com/
    echo.
    pause
    exit /b
)

echo [*] Dang tu dong cap nhat bai viet moi len GitHub...
git add .
git commit -m "Auto Update Magimir Web Content"
git push origin main

echo.
echo =======================================================
echo [OK] THANH CONG! Web magimir.tungmuvang.in da cap nhat!
echo =======================================================
pause
