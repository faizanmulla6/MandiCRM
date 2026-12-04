@echo off
cd /d "%~dp0"
set CSC=C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "dist" mkdir "dist"
if not exist "build\app.ico" powershell -NoProfile -ExecutionPolicy Bypass -File "build\make_icon.ps1"

echo Compiling Owner-Only MandiCRM_LicenseGenerator.exe ...
"%CSC%" /nologo /target:winexe /win32icon:"build\app.ico" /out:"dist\MandiCRM_LicenseGenerator.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /resource:"%CD%\tools\private_key.pem",private_key.pem "tools\LicenseGenerator.cs"
if %ERRORLEVEL% NEQ 0 (
    echo ERROR compiling MandiCRM_LicenseGenerator.exe
    exit /b 1
)
echo Done: dist\MandiCRM_LicenseGenerator.exe
