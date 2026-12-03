[Setup]
AppId={{58006B9F-9D0B-4775-A2D9-A5A92B18D386}
AppName=KalpaAyana
AppVersion={#AppVersion}
AppPublisher=Tathagata Mishra
AppPublisherURL=https://github.com/tathagatamishra/KalpaAyana
DefaultDirName={localappdata}\Programs\KalpaAyana
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
MinVersion=10.0.22000
ArchitecturesAllowed=x64os
ArchitecturesInstallIn64BitMode=x64os
SetupIconFile=..\Assets\KalpaAyana.ico
UninstallDisplayIcon={app}\KalpaAyana.exe
VersionInfoVersion={#AppVersion}
OutputDir={#OutputDir}
OutputBaseFilename=KalpaAyana-v{#AppVersion}-win-x64-setup
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
CloseApplications=yes
CloseApplicationsFilter=KalpaAyana.exe
RestartApplications=no

[Tasks]
Name: "startup"; Description: "Start KalpaAyana when I sign in"; Flags: unchecked

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\KalpaAyana"; Filename: "{app}\KalpaAyana.exe"; Parameters: "--planner"
Name: "{userstartup}\KalpaAyana at sign-in"; Filename: "{app}\KalpaAyana.exe"; Tasks: startup

[Run]
Filename: "{app}\KalpaAyana.exe"; Parameters: "--planner"; Description: "Open KalpaAyana"; Flags: nowait postinstall skipifsilent

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  InstalledVersion, SetupVersion: Int64;
begin
  Result := '';
  if GetPackedVersion(ExpandConstant('{app}\KalpaAyana.exe'), InstalledVersion) and
    StrToVersion('{#AppVersion}.0', SetupVersion) then
    if ComparePackedVersion(InstalledVersion, SetupVersion) > 0 then
      Result := 'A newer version of KalpaAyana is already installed in this folder.';
end;
