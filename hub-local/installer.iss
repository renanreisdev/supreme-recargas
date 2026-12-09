#define MyAppName "Agil OS - Hub Local LAN"
#define MyAppVersion "1.4.0"
#define MyAppPublisher "Supreme Apps"
#define MyAppURL "https://agilos.supremeapps.com.br"
#define MyAppExeName "AgilOS-Hub.exe"
#define MyServiceName "AgilOSLanHub"

[Setup]
AppId={{B7F2A7C9-4B39-4E37-A116-4E0A8B9C7D11}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={autopf}\AgilOS Hub Local
DefaultGroupName=Agil OS Hub Local
DisableProgramGroupPage=yes
OutputDir=dist
OutputBaseFilename=AgilOS-Hub-Setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
CloseApplications=yes

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Files]
Source: "dist\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Status do Agil OS Hub"; Filename: "http://localhost:4321"
Name: "{group}\Abrir Agil OS Hub"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"

[Run]
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""Agil OS LAN Hub HTTP"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""Agil OS LAN Hub HTTPS"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""Agil OS LAN Hub App"""; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""Agil OS LAN Hub HTTP"" dir=in action=allow profile=private,domain protocol=TCP localport=4321"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""Agil OS LAN Hub HTTPS"" dir=in action=allow profile=private,domain protocol=TCP localport=4322"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""Agil OS LAN Hub App"" dir=in action=allow profile=private,domain program=""{app}\{#MyAppExeName}"""; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "create {#MyServiceName} binPath= ""\""{app}\{#MyAppExeName}\"" --service"" start= auto depend= Tcpip DisplayName= ""{#MyAppName}"""; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "config {#MyServiceName} binPath= ""\""{app}\{#MyAppExeName}\"" --service"" start= auto depend= Tcpip DisplayName= ""{#MyAppName}"""; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "description {#MyServiceName} ""Hub Local LAN do Agil OS. Inicia automaticamente no boot do Windows antes do login para sincronizacao local e impressao direta."""; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "failure {#MyServiceName} reset= 86400 actions= restart/5000/restart/10000/restart/30000"; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "start {#MyServiceName}"; Flags: runhidden waituntilterminated
Filename: "http://localhost:4321"; Description: "Abrir página de status do Agil OS Hub no navegador"; Flags: shellexec nowait postinstall skipifsilent

[UninstallRun]
Filename: "sc.exe"; Parameters: "stop {#MyServiceName}"; RunOnceId: "StopHubService"; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "delete {#MyServiceName}"; RunOnceId: "DeleteHubService"; Flags: runhidden waituntilterminated
Filename: "taskkill"; Parameters: "/F /IM {#MyAppExeName}"; RunOnceId: "KillHubProcess"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""Agil OS LAN Hub HTTP"""; RunOnceId: "DelFwHttp"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""Agil OS LAN Hub HTTPS"""; RunOnceId: "DelFwHttps"; Flags: runhidden waituntilterminated
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""Agil OS LAN Hub App"""; RunOnceId: "DelFwApp"; Flags: runhidden waituntilterminated

[Code]
procedure CopyFileIfMissing(const SrcFile, DstFile: String);
begin
  if FileExists(SrcFile) and (not FileExists(DstFile)) then
  begin
    CopyFile(SrcFile, DstFile, False);
  end;
end;

procedure MigrateLegacyHubData();
var
  LegacyDir, TargetDir: String;
begin
  LegacyDir := ExpandConstant('{localappdata}\AgilOS-Hub');
  TargetDir := ExpandConstant('{commonappdata}\AgilOS-Hub');

  if (not FileExists(TargetDir + '\hub-config.json')) and FileExists(LegacyDir + '\hub-config.json') then
  begin
    ForceDirectories(TargetDir);
    CopyFileIfMissing(LegacyDir + '\hub-config.json', TargetDir + '\hub-config.json');
    CopyFileIfMissing(LegacyDir + '\hub-data.json', TargetDir + '\hub-data.json');
    CopyFileIfMissing(LegacyDir + '\hub-mutations.ndjson', TargetDir + '\hub-mutations.ndjson');
    CopyFileIfMissing(LegacyDir + '\hub-cert.pem', TargetDir + '\hub-cert.pem');
    CopyFileIfMissing(LegacyDir + '\hub-key.pem', TargetDir + '\hub-key.pem');
  end;
end;

procedure RemoveLegacyRunEntries();
begin
  RegDeleteValue(HKEY_LOCAL_MACHINE, 'Software\Microsoft\Windows\CurrentVersion\Run', 'AgilOSLanHub');
  RegDeleteValue(HKEY_CURRENT_USER, 'Software\Microsoft\Windows\CurrentVersion\Run', 'AgilOSLanHub');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Exec('sc.exe', 'stop {#MyServiceName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(1500);
  Exec('taskkill', '/F /IM {#MyAppExeName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(500);
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssInstall then
  begin
    RemoveLegacyRunEntries();
    MigrateLegacyHubData();
  end;
end;
