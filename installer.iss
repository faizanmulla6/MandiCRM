; Inno Setup Script for MandiCRM (Optional Setup.exe wrapper)
; Requires Inno Setup 6+ (https://jrsoftware.org/isinfo.php)

[Setup]
AppName=MandiCRM - Wholesale Vegetable Commission & Billing
AppVersion=1.0.0
AppPublisher=Cmech Droid Tech Solution
AppPublisherURL=tel:9591157740
DefaultDirName={localappdata}\Programs\MandiCRM
DefaultGroupName=MandiCRM
OutputDir=installer_output
OutputBaseFilename=MandiCRM_Setup
Compression=lzma
SolidCompression=yes
PrivilegesRequired=lowest

[Files]
Source: "app.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "server.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "db.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "utils.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "run.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "run_silent.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "stop.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "lib\*"; DestDir: "{app}\lib"; Flags: ignoreversion recursesubdirs
Source: "license\*"; DestDir: "{app}\license"; Flags: ignoreversion recursesubdirs
Source: "middleware\*"; DestDir: "{app}\middleware"; Flags: ignoreversion recursesubdirs
Source: "public\*"; DestDir: "{app}\public"; Flags: ignoreversion recursesubdirs
Source: "services\*"; DestDir: "{app}\services"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{group}\MandiCRM"; Filename: "wscript.exe"; Parameters: """{app}\run_silent.vbs"""; WorkingDir: "{app}"
Name: "{group}\Stop MandiCRM"; Filename: "{app}\stop.bat"; WorkingDir: "{app}"
Name: "{userdesktop}\MandiCRM"; Filename: "wscript.exe"; Parameters: """{app}\run_silent.vbs"""; WorkingDir: "{app}"

[Code]
var
  LicensePage: TInputFileWizardPage;

procedure InitializeWizard;
begin
  LicensePage := CreateInputFilePage(wpWelcome,
    'License Key Verification',
    'Select your MandiCRM License Key file (.lic) from your Computer or USB drive.',
    'Installation requires a valid license key from Cmech Droid Tech Solution (Mob: 9591157740).');
  LicensePage.Add('License Key File (.lic):', 'License Files (*.lic)|*.lic|All Files (*.*)|*.*', '.lic');
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = LicensePage.ID then
  begin
    if (LicensePage.Values[0] = '') or (not FileExists(LicensePage.Values[0])) then
    begin
      MsgBox('Please select a valid .lic license key file to continue installation.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    Exec('cmd.exe',
      '/c set STANDALONE_MODE=1&& cd /d "' + ExpandConstant('{app}') + '" && node -e "const fs=require(''fs''); require(''./license/licenseManager'').createMachineActivation(fs.readFileSync(''' + LicensePage.Values[0] + ''',''utf8''), ''' + ExpandConstant('{app}') + ''')"',
      '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    if ResultCode <> 0 then
      MsgBox('License key verification failed. The application will not start without a valid license.', mbError, MB_OK);
  end;
end;
