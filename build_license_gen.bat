@echo off
cd /d "%~dp0"
set CSC=C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "dist" mkdir "dist"
if not exist "build\app.ico" powershell -NoProfile -ExecutionPolicy Bypass -File "build\make_icon.ps1"

if exist "build\lic_stage" rmdir /s /q "build\lic_stage"
if exist "build\node_runtime.zip" del /f /q "build\node_runtime.zip"
mkdir "build\lic_stage"

for /f "delims=" %%i in ('where node') do (
    copy /y "%%i" "build\lic_stage\node.exe" >nul
    goto :lic_node_copied
)
:lic_node_copied

if not exist "build\lic_stage\node.exe" (
    echo ERROR: node.exe not found in PATH to bundle into License Generator.
    exit /b 1
)

echo Compressing bundled Node.js runtime for standalone License Generator...
powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('%CD%\build\lic_stage', '%CD%\build\node_runtime.zip')"
if not exist "build\node_runtime.zip" (
    echo ERROR creating build\node_runtime.zip
    exit /b 1
)

echo Compiling Standalone Owner-Only MandiCRM_LicenseGenerator.exe ...
"%CSC%" /nologo /target:winexe /win32icon:"build\app.ico" /out:"dist\MandiCRM_LicenseGenerator.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /resource:"%CD%\tools\private_key.pem",private_key.pem /resource:"%CD%\build\node_runtime.zip",node_runtime.zip "tools\LicenseGenerator.cs"
set COMP_ERR=%ERRORLEVEL%

rmdir /s /q "build\lic_stage"
del /f /q "build\node_runtime.zip"

if %COMP_ERR% NEQ 0 (
    echo ERROR compiling MandiCRM_LicenseGenerator.exe
    exit /b 1
)
echo Done: dist\MandiCRM_LicenseGenerator.exe (100%% standalone)
