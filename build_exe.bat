@echo off
cd /d "%~dp0"
echo ============================================================
echo   Building MandiCRM.exe and MandiCRM_Setup.exe ...
echo   Cmech Droid Tech Solution
echo ============================================================

set CSC=C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" (
    echo ERROR: .NET Framework C# compiler not found at %CSC%
    exit /b 1
)

if exist "dist" rmdir /s /q "dist"
if exist "build\stage" rmdir /s /q "build\stage"
if exist "build\payload.zip" del /f /q "build\payload.zip"
mkdir "dist"
mkdir "build\stage"
mkdir "build\stage\runtime"

echo [1/4] Generating vegetable app icon and compiling MandiCRM.exe launcher...
powershell -NoProfile -ExecutionPolicy Bypass -File "build\make_icon.ps1"
if %ERRORLEVEL% NEQ 0 (
    echo ERROR generating app.ico
    exit /b 1
)
"%CSC%" /nologo /target:winexe /win32icon:"build\app.ico" /out:"dist\MandiCRM.exe" /r:System.Windows.Forms.dll "build\MandiCRM_Launcher.cs"
if %ERRORLEVEL% NEQ 0 (
    echo ERROR compiling MandiCRM.exe
    exit /b 1
)

echo [2/4] Staging application files and Node.js runtime...
copy /y "dist\MandiCRM.exe" "build\stage\MandiCRM.exe" >nul
copy /y "app.js" "build\stage\" >nul
copy /y "server.js" "build\stage\" >nul
copy /y "db.js" "build\stage\" >nul
copy /y "utils.js" "build\stage\" >nul
copy /y "package.json" "build\stage\" >nul
copy /y "stop.bat" "build\stage\" >nul
xcopy /e /i /y /q "lib" "build\stage\lib" >nul
xcopy /e /i /y /q "license" "build\stage\license" >nul
xcopy /e /i /y /q "middleware" "build\stage\middleware" >nul
xcopy /e /i /y /q "public" "build\stage\public" >nul
xcopy /e /i /y /q "services" "build\stage\services" >nul

for /f "delims=" %%i in ('where node') do (
    copy /y "%%i" "build\stage\runtime\node.exe" >nul
    goto :node_copied
)
:node_copied

echo [3/4] Compressing payload.zip...
powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('%CD%\build\stage', '%CD%\build\payload.zip')"
if not exist "build\payload.zip" (
    echo ERROR creating payload.zip
    exit /b 1
)

echo [4/4] Compiling standalone MandiCRM_Setup.exe ...
"%CSC%" /nologo /target:winexe /win32icon:"build\app.ico" /out:"dist\MandiCRM_Setup.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /resource:"%CD%\build\payload.zip",payload.zip "build\MandiCRM_Setup.cs"
if %ERRORLEVEL% NEQ 0 (
    echo ERROR compiling MandiCRM_Setup.exe
    exit /b 1
)

rmdir /s /q "build\stage"
del /f /q "build\payload.zip"

echo.
echo ============================================================
echo   BUILD COMPLETE!
echo   - Standalone Installer: dist\MandiCRM_Setup.exe
echo   - Launcher Executable : dist\MandiCRM.exe
echo ============================================================
