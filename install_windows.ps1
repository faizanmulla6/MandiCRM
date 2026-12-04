$ErrorActionPreference = "Stop"

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host "ERROR: Node.js (v22+) is required to run MandiCRM." -ForegroundColor Red
    exit 1
}

$sourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$installDir = Join-Path $env:LOCALAPPDATA "Programs\MandiCRM"
$isUpdate = Test-Path $installDir

if ($isUpdate) {
    Write-Host "Earlier version detected. Updating MandiCRM (database will be preserved)..." -ForegroundColor Yellow
}

Write-Host "Step 1: Security Password Verification" -ForegroundColor Cyan
$secPwd = Read-Host "Enter One-Time Security Password" -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPwd)
$plainPwd = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
if ($plainPwd -ne "Qwerty@1999") {
    Write-Host "ERROR: Incorrect security password. Installation aborted." -ForegroundColor Red
    exit 1
}

Write-Host "`nStep 2: License Key Verification (Computer / USB Key)" -ForegroundColor Cyan
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = "Select MandiCRM License Key (.lic) from Computer or USB"
$dlg.Filter = "License Files (*.lic)|*.lic|All Files (*.*)|*.*"

$licenseText = ""
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    $licenseText = (Get-Content -Raw -Path $dlg.FileName).Trim()
    Write-Host "Selected license file: $($dlg.FileName)" -ForegroundColor Gray
} else {
    $licenseText = (Read-Host "Paste your MandiCRM License Key (CMDT-LIC-...)").Trim()
}

if (-not $licenseText) {
    Write-Host "ERROR: No license key provided. Installation aborted." -ForegroundColor Red
    exit 1
}

$env:MCRM_LIC_TEST = $licenseText
$verifyOut = & node -e "const lm = require('./license/licenseManager'); const p = lm.verifyLicenseKey(process.env.MCRM_LIC_TEST); console.log('VALID:' + p.customer + ' (' + p.license_id + ', Exp: ' + (p.expires_at || 'None') + ')');" 2>&1
$env:MCRM_LIC_TEST = $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: License verification failed: $verifyOut" -ForegroundColor Red
    exit 1
}
Write-Host "License Verified: $verifyOut" -ForegroundColor Green

Write-Host "`nStopping any running MandiCRM service..." -ForegroundColor Gray
Get-Process -Name node,MandiCRM -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*MandiCRM*' } | Stop-Process -Force -ErrorAction SilentlyContinue
cmd /c 'for /f "tokens=5" %a in (''netstat -aon ^| findstr :5050 ^| findstr LISTENING'') do taskkill /F /PID %a >nul 2>&1'
Start-Sleep -Milliseconds 600

Write-Host "Step 3: Installing MandiCRM to $installDir ..." -ForegroundColor Cyan
if (Test-Path $installDir) {
    Remove-Item -Recurse -Force $installDir
}
New-Item -ItemType Directory -Force -Path $installDir | Out-Null

$copyItems = @("app.js", "server.js", "db.js", "utils.js", "package.json", "run.bat", "run_silent.vbs", "stop.bat", "README.md", "lib", "license", "middleware", "public", "services")
foreach ($item in $copyItems) {
    $src = Join-Path $sourceDir $item
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $installDir $item) -Recurse -Force
    }
}
if (Test-Path (Join-Path $sourceDir "build\app.ico")) {
    Copy-Item -Path (Join-Path $sourceDir "build\app.ico") -Destination (Join-Path $installDir "app.ico") -Force
}

# Create installed runner script that enforces machine-bound license
$installedVbs = @"
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = appDir
cmd = "cmd /c set STANDALONE_MODE=1&& set REQUIRE_LICENSE_ACTIVATION=1&& set OPEN_BROWSER=1&& set PORT=5050&& node server.js"
WshShell.Run cmd, 0, False
"@
Set-Content -Path (Join-Path $installDir "launch_installed.vbs") -Value $installedVbs -Encoding ASCII

$uninstallBat = @"
@echo off
echo Uninstalling MandiCRM...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5050 ^| findstr LISTENING') do taskkill /F /PID %%a >nul 2>&1
del /f /q "%USERPROFILE%\Desktop\MandiCRM.lnk" >nul 2>&1
rmdir /s /q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\MandiCRM" >nul 2>&1
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\MandiCRM" /f >nul 2>&1
del /f /q "%LOCALAPPDATA%\VegetableCommissionCRM\activation.dat" >nul 2>&1
echo MandiCRM uninstalled. Your database in %%LOCALAPPDATA%%\VegetableCommissionCRM was preserved.
start "" /b cmd /c "timeout /t 2 /nobreak >nul & rmdir /s /q `"$installDir`""
"@
$uninstallPath = Join-Path $installDir "uninstall.bat"
Set-Content -Path $uninstallPath -Value $uninstallBat -Encoding ASCII

Write-Host "Step 4: Binding installation to this Windows machine..." -ForegroundColor Cyan
$env:STANDALONE_MODE = "1"
$env:MCRM_LIC_TEST = $licenseText
$env:MCRM_INST_DIR = $installDir
Push-Location $installDir
$bindOut = & node -e "const lm = require('./license/licenseManager'); const rec = lm.createMachineActivation(process.env.MCRM_LIC_TEST, process.env.MCRM_INST_DIR); console.log('BOUND:' + rec.license_id);" 2>&1
Pop-Location
$env:MCRM_LIC_TEST = $null
$env:MCRM_INST_DIR = $null
$env:STANDALONE_MODE = $null

if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Machine activation failed: $bindOut" -ForegroundColor Red
    exit 1
}

Write-Host "Step 5: Creating shortcuts & Control Panel uninstall entry..." -ForegroundColor Cyan
$ws = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath("Desktop")
$startMenu = Join-Path ([Environment]::GetFolderPath("Programs")) "MandiCRM"
New-Item -ItemType Directory -Force -Path $startMenu | Out-Null

$launchVbs = Join-Path $installDir "launch_installed.vbs"
$stopBat = Join-Path $installDir "stop.bat"
$icoFile = Join-Path $installDir "app.ico"

foreach ($lnkPath in @((Join-Path $desktop "MandiCRM.lnk"), (Join-Path $startMenu "MandiCRM.lnk"))) {
    $sc = $ws.CreateShortcut($lnkPath)
    $sc.TargetPath = "wscript.exe"
    $sc.Arguments = "`"$launchVbs`""
    $sc.WorkingDirectory = $installDir
    if (Test-Path $icoFile) { $sc.IconLocation = "$icoFile,0" }
    $sc.Description = "Launch MandiCRM - Wholesale Vegetable Commission & Billing"
    $sc.Save()
}

$stopSc = $ws.CreateShortcut((Join-Path $startMenu "Stop MandiCRM.lnk"))
$stopSc.TargetPath = $stopBat
$stopSc.WorkingDirectory = $installDir
$stopSc.Save()

$unSc = $ws.CreateShortcut((Join-Path $startMenu "Uninstall MandiCRM.lnk"))
$unSc.TargetPath = $uninstallPath
$unSc.WorkingDirectory = $installDir
$unSc.Save()

$regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MandiCRM"
New-Item -Path $regPath -Force | Out-Null
Set-ItemProperty -Path $regPath -Name "DisplayName" -Value "MandiCRM - Wholesale Vegetable Commission & Billing"
Set-ItemProperty -Path $regPath -Name "DisplayVersion" -Value "1.1.0"
Set-ItemProperty -Path $regPath -Name "Publisher" -Value "Cmech Droid Tech Solution"
Set-ItemProperty -Path $regPath -Name "HelpTelephone" -Value "9591157740"
if (Test-Path $icoFile) { Set-ItemProperty -Path $regPath -Name "DisplayIcon" -Value $icoFile }
Set-ItemProperty -Path $regPath -Name "InstallLocation" -Value $installDir
Set-ItemProperty -Path $regPath -Name "UninstallString" -Value "cmd.exe /c `"$uninstallPath`""
Set-ItemProperty -Path $regPath -Name "NoModify" -Value 1 -Type DWord
Set-ItemProperty -Path $regPath -Name "NoRepair" -Value 1 -Type DWord

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  MandiCRM installed & activated successfully!" -ForegroundColor Green
Write-Host "  Location: $installDir"
Write-Host "  Use the 'MandiCRM' shortcut on your Desktop to launch."
Write-Host "============================================================" -ForegroundColor Green
