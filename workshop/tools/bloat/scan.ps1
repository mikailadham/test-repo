# Looks at what is installed on this PC. It only reads: nothing here changes, removes or starts anything.
#
# Prints one line of JSON at a time: first {"event":"list",...}, then a {"event":"size",...} for each Store app,
# because adding up their files takes a while, and {"event":"done"} at the end.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
function Say($thing) { [Console]::Out.WriteLine(($thing | ConvertTo-Json -Compress -Depth 5)); [Console]::Out.Flush() }
function Day($date) { if ($date) { $date.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') } else { $null } }

# ---- programs with an uninstaller -------------------------------------------------------------------------------
$programs = @(
  foreach ($place in @(
      @{ id = 'machine'; hive = 'LocalMachine'; view = 'Registry64' },
      @{ id = 'machine32'; hive = 'LocalMachine'; view = 'Registry32' },
      @{ id = 'user'; hive = 'CurrentUser'; view = 'Registry64' })) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($place.hive, $place.view)
    $all = $base.OpenSubKey('SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall')
    if (-not $all) { continue }
    foreach ($name in $all.GetSubKeyNames()) {
      $key = $all.OpenSubKey($name)
      if (-not $key) { continue }
      $title = [string]$key.GetValue('DisplayName')
      # The ones Windows leaves out of its own list too: parts of something else, and updates.
      if (-not $title -or $key.GetValue('SystemComponent') -eq 1 -or $key.GetValue('ParentKeyName')) { continue }
      if ([string]$key.GetValue('ReleaseType') -match 'Update|Hotfix') { continue }
      $msi = ($key.GetValue('WindowsInstaller') -eq 1) -and ($name -match '^\{[0-9A-Fa-f-]{36}\}$')
      $remove = [string]$key.GetValue('UninstallString')
      if (-not $remove -and -not $msi) { continue }
      [ordered]@{
        place = $place.id; key = $name; name = $title; maker = [string]$key.GetValue('Publisher')
        version = [string]$key.GetValue('DisplayVersion'); kb = [long]$key.GetValue('EstimatedSize', 0)
        installed = [string]$key.GetValue('InstallDate'); folder = [string]$key.GetValue('InstallLocation')
        icon = [string]$key.GetValue('DisplayIcon'); uninstall = $remove; msi = [bool]$msi
        fixed = ($key.GetValue('NoRemove') -eq 1)
      }
    }
  }
)

# ---- apps from the Store ----------------------------------------------------------------------------------------
$names = @{}
foreach ($s in Get-StartApps) { if ($s.AppID -match '^([^!\\]+_[a-z0-9]{13})!') { if (-not $names[$Matches[1]]) { $names[$Matches[1]] = $s.Name } } }
$tasks = 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData'
$packages = @(Get-AppxPackage | Where-Object { -not $_.IsFramework -and -not $_.IsResourcePackage })
$apps = @(
  foreach ($p in $packages) {
    # 2 and 4 mean it starts with Windows.
    $starts = @(Get-ChildItem "$tasks\$($p.PackageFamilyName)" | Where-Object { $_.GetValue('State') -in 2, 4 }).Count -gt 0
    [ordered]@{
      family = $p.PackageFamilyName; full = $p.PackageFullName; package = $p.Name; name = [string]$names[$p.PackageFamilyName]
      maker = [string]$p.Publisher; version = [string]$p.Version; folder = [string]$p.InstallLocation
      system = ([string]$p.SignatureKind -eq 'System'); fixed = [bool]$p.NonRemovable; starts = $starts
      installed = Day (Get-Item -LiteralPath $p.InstallLocation).CreationTime
    }
  }
)

# ---- what starts with Windows -----------------------------------------------------------------------------------
$startup = New-Object System.Collections.ArrayList
function Allowed($hive, $list, $name) {
  $key = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, 'Registry64').OpenSubKey("Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\$list")
  if (-not $key) { return $true }
  # Assigned straight away: passing bytes through an if would turn them into a plain list.
  $value = $key.GetValue($name)
  # Task Manager keeps its switch here. An odd first number means it was turned off.
  -not ($value -is [byte[]] -and $value.Length -gt 0 -and ($value[0] % 2) -eq 1)
}
foreach ($r in @(
    @{ id = 'user'; hive = 'CurrentUser'; view = 'Registry64'; list = 'Run' },
    @{ id = 'machine'; hive = 'LocalMachine'; view = 'Registry64'; list = 'Run' },
    @{ id = 'machine32'; hive = 'LocalMachine'; view = 'Registry32'; list = 'Run32' })) {
  $key = [Microsoft.Win32.RegistryKey]::OpenBaseKey($r.hive, $r.view).OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Run')
  if (-not $key) { continue }
  foreach ($name in $key.GetValueNames()) {
    if (-not $name) { continue }
    [void]$startup.Add([ordered]@{ place = $r.id; name = $name; runs = [string]$key.GetValue($name); on = (Allowed $r.hive $r.list $name) })
  }
}
$shell = New-Object -ComObject WScript.Shell
foreach ($f in @(@{ id = 'folder'; at = 'Startup'; hive = 'CurrentUser' }, @{ id = 'folder-all'; at = 'CommonStartup'; hive = 'LocalMachine' })) {
  foreach ($file in Get-ChildItem -LiteralPath ([Environment]::GetFolderPath($f.at)) -File) {
    if ($file.Name -eq 'desktop.ini') { continue }
    $runs = if ($file.Extension -eq '.lnk') { $shell.CreateShortcut($file.FullName).TargetPath } else { $file.FullName }
    [void]$startup.Add([ordered]@{ place = $f.id; name = $file.Name; runs = [string]$runs; on = (Allowed $f.hive 'StartupFolder' $file.Name) })
  }
}

# ---- when things were last opened, and what is running now --------------------------------------------------------
$opened = @(
  foreach ($list in Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist') {
    $count = $list.OpenSubKey('Count')
    if (-not $count) { continue }
    foreach ($name in $count.GetValueNames()) {
      $bytes = $count.GetValue($name)
      if ($bytes -isnot [byte[]] -or $bytes.Length -lt 68) { continue }
      $when = [BitConverter]::ToInt64($bytes, 60)
      if ($when -gt 0) { [ordered]@{ name = $name; times = [BitConverter]::ToInt32($bytes, 4); last = Day ([DateTime]::FromFileTimeUtc($when)) } }
    }
  }
)
$running = @(Get-Process | Where-Object { $_.Path } | Group-Object Path | ForEach-Object {
    [ordered]@{ path = $_.Name; bytes = [long]($_.Group | Measure-Object WorkingSet64 -Sum).Sum }
  })

Say ([ordered]@{
    event = 'list'; programs = $programs; apps = $apps; startup = @($startup); opened = $opened; running = $running
    folders = [ordered]@{
      '6D809377-6AF0-444B-8957-A3773F02200E' = $env:ProgramW6432; '905E63B6-C1BF-494E-B29C-65B732D3D21A' = $env:ProgramW6432
      '7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E' = ${env:ProgramFiles(x86)}; 'F38BF404-1D43-42F2-9305-67DE0B28FC23' = $env:windir
      '1AC14E77-02E7-4E5D-B744-2EB1AE5198B7' = "$env:windir\System32"; 'F1B32785-6FBA-4FCF-9D55-7B8E7F157091' = $env:LOCALAPPDATA
    }
  })

$end = (Get-Date).AddSeconds(45)
foreach ($p in $packages) {
  if ((Get-Date) -gt $end) { break }
  $sum = [long]0
  try {
    foreach ($file in (New-Object IO.DirectoryInfo $p.InstallLocation).EnumerateFiles('*', 'AllDirectories')) { $sum += $file.Length }
  } catch { }
  if ($sum) { Say ([ordered]@{ event = 'size'; family = $p.PackageFamilyName; bytes = $sum }) }
}
Say @{ event = 'done' }
