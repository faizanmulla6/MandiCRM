@echo off
cd /d "%~dp0"
echo ============================================================
echo   MandiCRM - Windows Standalone Installer
echo   Software Developed by Cmech Droid Tech Solution
echo   Mob no: 9591157740
echo ============================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install_windows.ps1"
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo Installation did not complete.
    pause
    exit /b 1
)
echo.
pause
