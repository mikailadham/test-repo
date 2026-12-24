# Does one thing the person asked for: removes one app or program, turns one startup item on or off, or opens a
# Windows page. It never picks anything itself. What to do comes in as one line of JSON, not as arguments, so an odd
# program name can't turn into an option. Everything is looked up again here, so an old or made-up request finds
# nothing and stops.
#
#   { "do": "app", "id": <full package name> }
#   { "do": "program", "place": machine | machine32 | user, "id": <key>, "name": <the name it must still have> }
#   { "do": "startup", "place": user | folder, "id": <its name>, "on": true | false }
#   { "do": "page", "id": apps | startup | store:<package family> }
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
function Say($event, $more = @{}) {
  $line = [ordered]@{ event = $event }
  foreach ($k in $more.Keys) { $line[$k] = $more[$k] }
  [Console]::Out.WriteLine(($line | ConvertTo-Json -Compress)); [Console]::Out.Flush()
}
function Stop-Here($why, $text = '') { Say 'no' @{ why = $why; text = [string]$text }; exit 0 }
$ask = [Console]::In.ReadLine() | ConvertFrom-Json
$Do = [string]$ask.do; $Id = [string]$ask.id; $Place = [string]$ask.place; $Name = [string]$ask.name
if ($Do -notin 'app', 'program', 'startup', 'page') { Stop-Here 'unknown' }
$lists = @{
  machine = @('LocalMachine', 'Registry64'); machine32 = @('LocalMachine', 'Registry32'); user = @('CurrentUser', 'Registry64')
}

if ($Do -eq 'page') {
  $page = switch -Regex ($Id) {
    '^apps$' { 'ms-settings:appsfeatures' }
    '^startup$' { 'ms-settings:startupapps' }
    '^store:[A-Za-z0-9.-]+_[a-z0-9]{13}$' { "ms-windows-store://pdp/?PFN=$($Id.Substring(6))" }
  }
  if (-not $page) { Stop-Here 'unknown' }
  Start-Process $page
  Say 'done'
  exit 0
}

if ($Do -eq 'app') {
  $package = Get-AppxPackage | Where-Object { $_.PackageFullName -eq $Id }
  if (-not $package) { Stop-Here 'gone' }
  if ($package.NonRemovable -or $package.IsFramework -or [string]$package.SignatureKind -eq 'System') { Stop-Here 'fixed' }
  try { Remove-AppxPackage -Package $package.PackageFullName } catch { Stop-Here 'refused' $_.Exception.Message }
  if (Get-AppxPackage -Name $package.Name | Where-Object { $_.PackageFamilyName -eq $package.PackageFamilyName }) { Stop-Here 'refused' }
  Say 'done'
  exit 0
}

if ($Do -eq 'startup') {
  # Only what belongs to this person. The rest needs an administrator, so that is done in Windows itself.
  $list = @{ user = 'Run'; folder = 'StartupFolder' }[$Place]
  if (-not $list) { Stop-Here 'admin' }
  $there = if ($Place -eq 'user') {
    $run = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Run')
    $run -and $run.GetValueNames() -contains $Id
  } else {
    ($Id -eq [IO.Path]::GetFileName($Id)) -and (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('Startup')) $Id) -PathType Leaf)
  }
  if (-not $there) { Stop-Here 'gone' }
  # The same switch as in Task Manager. The item itself stays, so turning it back on is one press.
  $bytes = New-Object byte[] 12
  $bytes[0] = 2
  if ($ask.on -ne $true) { $bytes[0] = 3; [BitConverter]::GetBytes([DateTime]::UtcNow.ToFileTimeUtc()).CopyTo($bytes, 4) }
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\$list")
  $key.SetValue($Id, $bytes, 'Binary')
  Say 'done'
  exit 0
}

# ---- a program: start its own uninstaller, and watch for it to leave the list ------------------------------------
$at = $lists[$Place]
if (-not $at -or $Id -match '[\\/]') { Stop-Here 'unknown' }
function Find-It {
  $key = [Microsoft.Win32.RegistryKey]::OpenBaseKey($at[0], $at[1]).OpenSubKey("SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$Id")
  if ($key -and [string]$key.GetValue('DisplayName') -ceq $Name) { $key }
}
$key = Find-It
if (-not $key) { Stop-Here 'gone' }
if ($key.GetValue('NoRemove') -eq 1) { Stop-Here 'fixed' }

$system = [Environment]::SystemDirectory
if ($key.GetValue('WindowsInstaller') -eq 1 -and $Id -match '^\{[0-9A-Fa-f-]{36}\}$') {
  $file = "$system\msiexec.exe"
  $rest = "/x$Id"
} else {
  $line = [Environment]::ExpandEnvironmentVariables([string]$key.GetValue('UninstallString')).Trim()
  $file = $null
  if ($line -match '^"([^"]+)"\s*(.*)$') { $file = $Matches[1]; $rest = $Matches[2] }
  else {
    # Without quotes, a path with spaces in it ends at the first .exe that is really there.
    foreach ($m in [regex]::Matches($line, '(?i)\.exe(?=\s|$)')) {
      $try = $line.Substring(0, $m.Index + 4)
      if (Test-Path -LiteralPath $try -PathType Leaf) { $file = $try; $rest = $line.Substring($m.Index + 4).Trim(); break }
    }
    if (-not $file -and $line -match '^([\w.-]+\.exe)\s*(.*)$') { $file = "$system\$($Matches[1])"; $rest = $Matches[2] }
  }
  # Anything that isn't plainly a program is left to Windows.
  $known = $file -and [IO.Path]::IsPathRooted($file) -and [IO.Path]::GetExtension($file) -eq '.exe' -and (Test-Path -LiteralPath $file -PathType Leaf)
  if (-not $known -or [IO.Path]::GetFileNameWithoutExtension($file) -match '^(cmd|powershell|pwsh|wscript|cscript|mshta)$') { Stop-Here 'odd' }
}
try {
  $start = @{ FilePath = $file; PassThru = $true; WorkingDirectory = [IO.Path]::GetDirectoryName($file) }
  if ($rest) { $start.ArgumentList = $rest }
  $run = Start-Process @start
} catch {
  $code = $_.Exception.InnerException.NativeErrorCode
  if ($code -eq 1223 -or "$($_.Exception.Message)" -match 'cancel') { Stop-Here 'declined' }
  Stop-Here 'refused' $_.Exception.Message
}
Say 'started'
$told = $false
# Many uninstallers start a second program and close themselves, so only the list says when it is really gone.
# This goes on until it is, or until Workshop stops it because the person doesn't want to wait.
while ($true) {
  if (-not (Find-It)) { Say 'done'; exit 0 }
  # Workshop is gone, so nobody is waiting any more. The uninstaller itself carries on.
  if ($ask.workshop -and -not (Get-Process -Id $ask.workshop -ErrorAction SilentlyContinue)) { exit 0 }
  if (-not $told -and $run.HasExited) {
    $told = $true
    $code = $run.ExitCode
    if ($file -like '*\msiexec.exe' -and $code -in 1602, 1223) { Stop-Here 'cancelled' }
    Say 'closed'
  }
  Start-Sleep -Milliseconds 700
}
