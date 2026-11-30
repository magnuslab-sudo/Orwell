# Proves, on a real Windows machine, that updating or uninstalling Orwell never
# deletes files that Orwell did not install.
#
# Runs every scenario against the real installers: the published old versions
# and the two builds of this commit (NEW, and NEXT = NEW with a higher version).
# Each scenario starts from a machine with no Orwell installed, prints PASS or
# FAIL, and the script exits 1 if any scenario fails.
param(
  [Parameter(Mandatory)] [string] $Old136,
  [Parameter(Mandatory)] [string] $Old129,
  [Parameter(Mandatory)] [string] $New,
  [Parameter(Mandatory)] [string] $Next,
  [Parameter(Mandatory)] [string] $NewVersion,
  [Parameter(Mandatory)] [string] $NextVersion,
  [Parameter(Mandatory)] [string] $AppEntriesFile,
  [Parameter(Mandatory)] [string] $RepoRoot
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3

$Parent = 'C:\PortableApps'
$Custom = Join-Path $Parent 'Orwell'
$Programs = Join-Path $env:LOCALAPPDATA 'Programs'
$Default = Join-Path $Programs 'Orwell'
$Uninstaller = 'Uninstall Orwell.exe'
# The app as the auto-update starts it (ARGUMENTOS_DO_INSTALADOR in
# apps/client/src/main/actualizacao-windows.ts).
$AutoUpdateArgs = @('--updated', '/S', '--force-run')
$UnicodeName = 'notes ' + [char]0x00E7 + [char]0x00E3 + 'o ' + [char]0x65E5 + [char]0x672C + '.txt'
# Top-level names an Orwell install writes (win-unpacked of NEW, plus the
# uninstaller and its icon).
$AppEntries = @(Get-Content -LiteralPath $AppEntriesFile -Encoding utf8) + @($Uninstaller, 'uninstallerIcon.ico')

$Results = [System.Collections.Generic.List[object]]::new()

function Log([string] $Message) { Write-Host "[$(Get-Date -Format HH:mm:ss)] $Message" }

function Fail([string] $Message) { throw $Message }

# --- processes ---------------------------------------------------------------

function Stop-Orwell {
  for ($i = 0; $i -lt 30; $i++) {
    $running = @(Get-Process -Name 'Orwell' -ErrorAction SilentlyContinue)
    if ($running.Count -eq 0) { return }
    $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
  }
  Fail 'Orwell.exe is still running after 30 s'
}

# NSIS uninstallers copy themselves to %TEMP% (Un_*.exe) and return at once.
function Wait-Uninstallers {
  for ($i = 0; $i -lt 180; $i++) {
    $left = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'Un_*' -or $_.Name -like 'Au_*' })
    if ($left.Count -eq 0) { return }
    Start-Sleep -Seconds 1
  }
  Fail 'an NSIS uninstaller is still running after 180 s'
}

function Invoke-Exe([string] $Exe, [string[]] $Arguments, [int] $TimeoutSec = 600) {
  Log "run: $(Split-Path $Exe -Leaf) $($Arguments -join ' ')"
  $p = Start-Process -FilePath $Exe -ArgumentList $Arguments -PassThru
  $null = $p.Handle  # keeps the exit code readable after the process ends
  if (-not $p.WaitForExit($TimeoutSec * 1000)) {
    $p | Stop-Process -Force -ErrorAction SilentlyContinue
    Fail "$(Split-Path $Exe -Leaf) did not finish in $TimeoutSec s"
  }
  Wait-Uninstallers
  Log "exit code: $($p.ExitCode)"
  return $p.ExitCode
}

# --- machine state -----------------------------------------------------------

function Get-UninstallKeys {
  $roots = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
  foreach ($root in $roots) {
    if (-not (Test-Path $root)) { continue }
    Get-ChildItem $root | Where-Object { ($_.GetValue('DisplayName') -as [string]) -like 'Orwell*' }
  }
}

# An update run with --force-run starts the app through the shell, after the
# installer has exited: as an elevated user the app can appear a moment after
# Stop-Orwell found nothing. So the folders are removed with retries, stopping
# the app again before each try.
function Remove-WithRetry([scriptblock] $Remove) {
  for ($i = 0; ; $i++) {
    Stop-Orwell
    try { & $Remove; return } catch { if ($i -ge 60) { throw } }
    Start-Sleep -Seconds 1
  }
}

function Reset-Machine {
  Stop-Orwell
  Wait-Uninstallers
  if (Test-Path $Parent) {
    & icacls $Parent /reset /T /C /Q | Out-Null
    Remove-WithRetry { Remove-Item -LiteralPath $Parent -Recurse -Force }
  }
  Remove-WithRetry {
    Get-ChildItem -LiteralPath $Programs -Directory -Filter 'Orwell*' -ErrorAction SilentlyContinue |
      Remove-Item -Recurse -Force
  }
  foreach ($key in @(Get-UninstallKeys)) {
    $guidKey = "HKCU:\Software\$($key.PSChildName)"
    if (Test-Path $guidKey) { Remove-Item $guidKey -Recurse -Force }
    Remove-Item $key.PSPath -Recurse -Force
  }
  New-Item -ItemType Directory -Path $Parent -Force | Out-Null
}

function Install-Fresh([string] $Exe, [string] $Dir) {
  # /D must be the last argument, without quotes.
  $code = if ($Dir) { Invoke-Exe $Exe @('/S', "/D=$Dir") } else { Invoke-Exe $Exe @('/S') }
  Stop-Orwell
  if ($code -ne 0) { Fail "fresh install of $(Split-Path $Exe -Leaf) exited with $code" }
  $target = if ($Dir) { $Dir } else { $Default }
  if (-not (Test-Path -LiteralPath (Join-Path $target 'Orwell.exe'))) { Fail "fresh install: no Orwell.exe in $target" }
}

# --- user files --------------------------------------------------------------

function Add-UserFiles([string] $Dir) {
  New-Item -ItemType Directory -Force -Path (Join-Path $Dir 'portable-data'), (Join-Path $Dir 'backups\b1'), (Join-Path $Dir 'empty folder') | Out-Null
  $bytes = [byte[]]::new(65536)
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  [IO.File]::WriteAllBytes((Join-Path $Dir 'portable-data\vault.enc'), $bytes)
  [IO.File]::WriteAllText((Join-Path $Dir 'backups\b1\x.txt'), "backup $(New-Guid)")
  [IO.File]::WriteAllText((Join-Path $Dir 'notes.txt'), "notes $(New-Guid)")
  [IO.File]::WriteAllText((Join-Path $Dir $UnicodeName), "unicode name $(New-Guid)")
}

# Every file and folder under $Dir that is not an app entry, with its SHA-256
# (files only; $null when the file is locked by a running app).
function Get-UserSnapshot([string] $Dir) {
  $snap = [ordered]@{}
  foreach ($top in Get-ChildItem -LiteralPath $Dir -Force) {
    if ($AppEntries -contains $top.Name) { continue }
    $items = @($top)
    if ($top.PSIsContainer) { $items += @(Get-ChildItem -LiteralPath $top.FullName -Recurse -Force) }
    foreach ($item in $items) {
      $rel = $item.FullName.Substring($Dir.Length + 1)
      if ($item.PSIsContainer) { $snap[$rel] = '<dir>'; continue }
      try { $snap[$rel] = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash }
      catch { $snap[$rel] = $null }
    }
  }
  return $snap
}

# Names a running Electron app removes itself on exit; they are not user data.
function Test-Transient([string] $Rel) {
  $leaf = Split-Path $Rel -Leaf
  return $leaf -match '^(lockfile|Singleton.*|.*\.tmp|.*-journal)$'
}

# $Seeded: paths whose content must be byte-identical. Every other path of the
# snapshot must still exist (a running app may rewrite its own profile files).
function Assert-UserFiles([string] $Dir, $Snapshot, [string[]] $Seeded) {
  $missing = @(); $changed = @()
  foreach ($rel in $Snapshot.Keys) {
    $path = Join-Path $Dir $rel
    if (-not (Test-Path -LiteralPath $path)) {
      if (-not (Test-Transient $rel)) { $missing += $rel }
      continue
    }
    if ($Seeded -contains $rel) {
      $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
      if ($hash -ne $Snapshot[$rel]) { $changed += $rel }
    }
  }
  if ($missing.Count) { Fail "user files missing: $($missing -join ', ')" }
  if ($changed.Count) { Fail "user files changed: $($changed -join ', ')" }
  Log "user files intact: $($Snapshot.Count) paths, $($Seeded.Count) checked byte for byte"
}

$SeededFiles = @('portable-data\vault.enc', 'backups\b1\x.txt', 'notes.txt', $UnicodeName)

function Get-AsarVersion([string] $Dir) {
  $asar = Join-Path $Dir 'resources\app.asar'
  Push-Location $RepoRoot
  try {
    $v = & node -e "process.stdout.write(JSON.parse(require('@electron/asar').extractFile(process.argv[1], 'package.json').toString()).version)" $asar
  } finally { Pop-Location }
  return $v
}

function Assert-AppVersion([string] $Dir, [string] $Version) {
  $exe = Join-Path $Dir 'Orwell.exe'
  if (-not (Test-Path -LiteralPath $exe)) { Fail "no Orwell.exe in $Dir" }
  $file = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
  $asar = Get-AsarVersion $Dir
  if ($file -ne $Version -and $file -notlike "$Version.*") { Fail "Orwell.exe ProductVersion is $file, expected $Version" }
  if ($asar -ne $Version) { Fail "app.asar package.json version is $asar, expected $Version" }
  if (-not (Test-Path -LiteralPath (Join-Path $Dir $Uninstaller))) { Fail "no '$Uninstaller' in $Dir" }
  Log "app version in ${Dir}: exe $file, asar $asar"
}

function Assert-NoPreserved([string] $In) {
  $left = @(Get-ChildItem -LiteralPath $In -Directory -Filter 'Orwell-preserved-*' -ErrorAction SilentlyContinue)
  if ($left.Count) { Fail "preserved folder left behind: $($left.Name -join ', ')" }
}

function Assert-NoAppEntries([string] $Dir, [string[]] $Except = @()) {
  $left = @(Get-ChildItem -LiteralPath $Dir -Force | Where-Object { $AppEntries -contains $_.Name -and $Except -notcontains $_.Name })
  if ($left.Count) { Fail "app entries left after uninstall: $($left.Name -join ', ')" }
}

function Start-PortableApp([string] $Dir) {
  $exe = Join-Path $Dir 'Orwell.exe'
  Start-Process -FilePath $exe -ArgumentList "--user-data-dir=$Dir\portable-data" | Out-Null
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    $mine = @(Get-Process -Name 'Orwell' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
    if ($mine.Count -gt 0 -and $i -ge 10) {
      Log "Orwell is running from $Dir ($($mine.Count) processes)"
      return
    }
  }
  Fail "Orwell did not start from $Dir"
}

# --- scenarios ---------------------------------------------------------------

function Invoke-Scenario([string] $Name, [scriptblock] $Body) {
  Write-Host ''
  Write-Host "=== $Name"
  $ok = $true; $detail = ''
  try {
    Reset-Machine
    & $Body
  } catch {
    $ok = $false
    $detail = $_.Exception.Message
    Log "error: $detail"
    Log ($_.ScriptStackTrace)
  }
  try { Stop-Orwell } catch {}
  $status = if ($ok) { 'PASS' } else { 'FAIL' }
  Write-Host "$status  $Name$(if ($detail) { "  ($detail)" })"
  $Results.Add([pscustomobject]@{ Scenario = $Name; Result = $status; Detail = $detail })
}

# Update of an old install in the custom folder, with user files.
function Test-Update([string] $OldExe, [string] $NewExe, [string] $NewVer, [string[]] $UpdateArgs, [switch] $AppRunning) {
  Install-Fresh $OldExe $Custom
  Add-UserFiles $Custom
  if ($AppRunning) { Start-PortableApp $Custom }
  $snap = Get-UserSnapshot $Custom
  $code = Invoke-Exe $NewExe $UpdateArgs
  Stop-Orwell
  if ($code -ne 0) { Fail "update exited with $code" }
  Assert-UserFiles $Custom $snap $SeededFiles
  Assert-AppVersion $Custom $NewVer
  Assert-NoPreserved $Parent
}

Invoke-Scenario 'control: stock 1.3.29 -> stock 1.3.36 in a custom folder wipes user files (the reported bug)' {
  Install-Fresh $Old129 $Custom
  Add-UserFiles $Custom
  $code = Invoke-Exe $Old136 $AutoUpdateArgs
  Stop-Orwell
  if ($code -ne 0) { Fail "stock update exited with $code" }
  $left = @($SeededFiles | Where-Object { Test-Path -LiteralPath (Join-Path $Custom $_) })
  if ($left.Count -eq $SeededFiles.Count) { Fail 'the stock update kept the user files: the test does not reproduce the bug' }
  Log "stock update kept $($left.Count) of $($SeededFiles.Count) user files: bug reproduced"
}

Invoke-Scenario 'a1: 1.3.36 -> NEW, custom folder, silent (/S)' {
  Test-Update $Old136 $New $NewVersion @('/S')
}
Invoke-Scenario 'a2: 1.3.36 -> NEW, custom folder, auto-update (--updated /S --force-run)' {
  Test-Update $Old136 $New $NewVersion $AutoUpdateArgs
}
Invoke-Scenario 'b1: 1.3.36 running with a portable profile -> NEW, silent (/S)' {
  Test-Update $Old136 $New $NewVersion @('/S') -AppRunning
}
Invoke-Scenario 'b2: 1.3.36 running with a portable profile -> NEW, auto-update' {
  Test-Update $Old136 $New $NewVersion $AutoUpdateArgs -AppRunning
}
Invoke-Scenario 'c1: 1.3.29 -> NEW, custom folder, silent (/S)' {
  Test-Update $Old129 $New $NewVersion @('/S')
}
Invoke-Scenario 'c2: 1.3.29 -> NEW, custom folder, auto-update' {
  Test-Update $Old129 $New $NewVersion $AutoUpdateArgs
}

# The move-out cannot happen: the update must stop before any uninstaller runs.
function Test-MoveOutFailure([string[]] $UpdateArgs, [scriptblock] $Block, [scriptblock] $Unblock) {
  Install-Fresh $Old136 $Custom
  Add-UserFiles $Custom
  $snap = Get-UserSnapshot $Custom
  & $Block
  try {
    $code = Invoke-Exe $New $UpdateArgs
  } finally {
    Stop-Orwell
    & $Unblock
  }
  if ($code -eq 0) { Fail 'the update reported success although the user files could not be moved out' }
  Assert-UserFiles $Custom $snap $SeededFiles
  Assert-AppVersion $Custom '1.3.36'
  Assert-NoPreserved $Parent
  if (-not @(Get-UninstallKeys).Count) { Fail 'the uninstall entry of 1.3.36 is gone' }
}

# The current user by SID: "$env:USERDOMAIN\$env:USERNAME" is WORKGROUP\<user> in an
# SSH session, which icacls cannot resolve, and the deny would silently not apply.
$Me = '*' + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
# icacls that must succeed: a scenario whose ACL was not applied tests nothing.
function Set-Acl-Or-Fail([string[]] $Arguments) {
  $out = & icacls @Arguments 2>&1
  if ($LASTEXITCODE -ne 0) { Fail "icacls $($Arguments -join ' ') failed ($LASTEXITCODE): $out" }
}
# The block must really hold for the user running the test, or the scenario
# tests nothing. Two traps, both seen on a real Windows 11 machine:
#  - an elevated administrator gets FILE_DELETE_CHILD on the install folder
#    (Administrators:F), which lets a rename through although the file denies
#    DELETE: d1 and d2 also deny delete-child on the install folder;
#  - a token with SeRestorePrivilege enabled (an OpenSSH session) creates
#    folders through any deny, because CreateDirectory asks for backup intent.
# So each scenario first checks, as the test user, that the block holds.
function Assert-Unmovable([string] $File) {
  $probe = Join-Path $Parent "precheck-$(New-Guid)"
  try { [IO.File]::Move($File, $probe) } catch { Log "precondition holds: $(Split-Path $File -Leaf) cannot be moved"; return }
  [IO.File]::Move($probe, $File)
  Fail "precondition not met: $File can still be moved by $Me, the scenario would test nothing"
}
function Assert-ParentNotWritable {
  $probe = Join-Path $Parent "precheck-$(New-Guid)"
  try { [IO.Directory]::CreateDirectory($probe) | Out-Null } catch { Log "precondition holds: no folder can be created in $Parent"; return }
  Remove-Item -LiteralPath $probe -Force
  Fail "precondition not met: $Me can still create folders in $Parent (SeRestorePrivilege enabled?), the scenario would test nothing"
}
function Block-UserFile([string] $File) {
  Set-Acl-Or-Fail @($File, '/deny', "${Me}:(R,D)")
  Set-Acl-Or-Fail @($Custom, '/deny', "${Me}:(DC)")
  Assert-Unmovable $File
}
function Unblock-UserFile([string] $File) {
  Set-Acl-Or-Fail @($Custom, '/remove:d', $Me)
  Set-Acl-Or-Fail @($File, '/remove:d', $Me)
}
Invoke-Scenario 'd1: a user file denied read+delete (icacls) -> NEW /S stops, nothing deleted' {
  $file = Join-Path $Custom 'notes.txt'
  Test-MoveOutFailure @('/S') { Block-UserFile $file } { Unblock-UserFile $file }
}
Invoke-Scenario 'd2: a user file denied read+delete (icacls) -> NEW auto-update stops, nothing deleted' {
  $file = Join-Path $Custom $UnicodeName
  Test-MoveOutFailure $AutoUpdateArgs { Block-UserFile $file } { Unblock-UserFile $file }
}
Invoke-Scenario 'd3: parent folder denied write (no preserved folder possible) -> NEW auto-update stops, nothing deleted' {
  Test-MoveOutFailure $AutoUpdateArgs { Set-Acl-Or-Fail @($Parent, '/deny', "${Me}:(W)"); Assert-ParentNotWritable } { Set-Acl-Or-Fail @($Parent, '/remove:d', $Me) }
}

Invoke-Scenario 'e1: uninstall NEW (silent) from a custom folder with user files: user files stay, app files go' {
  Test-Update $Old136 $New $NewVersion $AutoUpdateArgs
  $snap = Get-UserSnapshot $Custom
  $code = Invoke-Exe (Join-Path $Custom $Uninstaller) @('/S')
  if ($code -ne 0) { Fail "uninstaller exited with $code" }
  Assert-UserFiles $Custom $snap $SeededFiles
  Assert-NoAppEntries $Custom
  if (@(Get-UninstallKeys).Count) { Fail 'the uninstall entry is still in the registry' }
}
Invoke-Scenario 'e2: uninstall NEW (silent) from a custom folder with no user files: the folder is removed' {
  Install-Fresh $New $Custom
  $code = Invoke-Exe (Join-Path $Custom $Uninstaller) @('/S')
  if ($code -ne 0) { Fail "uninstaller exited with $code" }
  if (Test-Path -LiteralPath $Custom) { Fail "$Custom still exists: $(@(Get-ChildItem -LiteralPath $Custom -Force).Name -join ', ')" }
}

function Test-DefaultFolder([string[]] $UpdateArgs) {
  Install-Fresh $Old136 $null
  $code = Invoke-Exe $New $UpdateArgs
  Stop-Orwell
  if ($code -ne 0) { Fail "update exited with $code" }
  Assert-AppVersion $Default $NewVersion
  $extra = @(Get-ChildItem -LiteralPath $Default -Force | Where-Object { $AppEntries -notcontains $_.Name })
  if ($extra.Count) { Fail "unexpected entries in the default folder: $($extra.Name -join ', ')" }
  Assert-NoPreserved $Programs
  $code = Invoke-Exe (Join-Path $Default $Uninstaller) @('/S')
  if ($code -ne 0) { Fail "uninstaller exited with $code" }
  if (Test-Path -LiteralPath $Default) { Fail "$Default still exists after uninstall" }
}
Invoke-Scenario 'f1: default folder, 1.3.36 -> NEW silent (/S), then uninstall' { Test-DefaultFolder @('/S') }
Invoke-Scenario 'f2: default folder, 1.3.36 -> NEW auto-update, then uninstall' { Test-DefaultFolder $AutoUpdateArgs }

Invoke-Scenario 'g1: NEW -> NEXT, custom folder with user files, auto-update' {
  Test-Update $New $Next $NextVersion $AutoUpdateArgs
}
Invoke-Scenario 'g2: NEW -> NEXT, custom folder with user files, app running, silent (/S)' {
  Test-Update $New $Next $NextVersion @('/S') -AppRunning
}
# The new uninstaller on its own, in update mode, as an installer runs it
# (uninstallOldVersion: --updated /S _?=<dir>), with no installer moving files
# out first. This is the customRemoveFiles half of the fix.
Invoke-Scenario 'g3: NEW uninstaller alone in update mode (--updated /S _?=dir) keeps user files' {
  Install-Fresh $New $Custom
  Add-UserFiles $Custom
  $snap = Get-UserSnapshot $Custom
  $code = Invoke-Exe (Join-Path $Custom $Uninstaller) @('--updated', '/S', "_?=$Custom")
  if ($code -ne 0) { Fail "uninstaller exited with $code" }
  Assert-UserFiles $Custom $snap $SeededFiles
  # With _?= the uninstaller runs in place and cannot delete itself.
  Assert-NoAppEntries $Custom @($Uninstaller)
}

Write-Host ''
Write-Host '=== Summary'
$Results | Format-Table -AutoSize -Wrap | Out-String -Width 200 | Write-Host
$Results | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $env:RUNNER_TEMP 'installer-test-results.json') -Encoding utf8
if (@($Results | Where-Object Result -eq 'FAIL').Count) { exit 1 }
exit 0
