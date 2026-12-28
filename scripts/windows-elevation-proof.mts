/**
 * Writes the Windows proof of D-7: the elevated part of an all-users update
 * loads nothing that the user's own environment names.
 *
 *   npx tsx scripts/windows-elevation-proof.mts > elevation.ps1
 *
 * Run `elevation.ps1` in a disposable Windows machine, in Windows PowerShell.
 * It needs no Orwell and changes only what it puts back. The harmless marks are:
 *  - a .NET profiler that does not exist: a program that tries to load it leaves
 *    a ".NET Runtime" event 1022 or 1023 in the Application log;
 *  - a module with the name of one of PowerShell's own, in the Documents of the
 *    user: a PowerShell that loads it writes a file.
 * Each mark is first shown to work on a plain PowerShell (the control), then
 * the real request of this commit runs with the same marks.
 */
import { guiaoDeElevacao, guiaoElevado } from "../apps/client/src/main/actualizacao-windows.ts"

const real = guiaoElevado({ caminho: "C:\\none\\Orwell-1.0.0-windows-x64.exe", sha512: "00".repeat(64) }, ["/S"])
// The real first line, then a command from a module, and an exit code to see come back.
const harmless = [real.split("\n")[0], "[void](Join-Path 'C:\\' 'x')", "exit 24"].join("\n")
const request = guiaoDeElevacao(harmless)
  .split("\n")
  .filter((line) => /^\$p\.(FileName|Arguments) = /.test(line))
if (request.length !== 2) throw new Error("the elevation request changed: this proof must change too")

console.log(`$ErrorActionPreference = 'Stop'
$script:fails = 0
function Check($name, $ok, $detail = '') { if ($ok) { "PASS $name $detail" } else { "FAIL $name $detail"; $script:fails++ } }
$env:ORWELL_POWERSHELL = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
$module = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'WindowsPowerShell\\Modules\\Microsoft.PowerShell.Management'
$mark = Join-Path $env:TEMP 'orwell-module-mark.txt'
if (Test-Path $module) { throw "this machine already has $module" }
function Run($file, $arguments) {
  Remove-Item $mark -ErrorAction SilentlyContinue
  $since = Get-Date
  $env:COR_ENABLE_PROFILING = '1'; $env:COR_PROFILER = '{11111111-2222-3333-4444-555555555555}'; $env:COR_PROFILER_PATH = 'C:\\none\\none.dll'
  try {
    $p = New-Object System.Diagnostics.ProcessStartInfo
    $p.FileName = $file; $p.Arguments = $arguments; $p.UseShellExecute = $true; $p.Verb = 'runas'; $p.WindowStyle = 'Hidden'
    $q = [System.Diagnostics.Process]::Start($p); $q.WaitForExit()
  } finally { Remove-Item Env:COR_ENABLE_PROFILING, Env:COR_PROFILER, Env:COR_PROFILER_PATH }
  Start-Sleep 3
  $events = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = '.NET Runtime'; StartTime = $since } -ErrorAction SilentlyContinue | Where-Object { $_.Id -in 1022, 1023 }).Count
  [pscustomobject]@{ Exit = $q.ExitCode; Profiler = $events; Module = (Test-Path $mark) }
}
$p = New-Object System.Diagnostics.ProcessStartInfo
${request.join("\n")}
$file = $p.FileName; $arguments = $p.Arguments
$userEnvironment = 'HKCU:\\Environment'
try {
  [void](New-Item -ItemType Directory -Force $module)
  Set-Content (Join-Path $module 'Microsoft.PowerShell.Management.psm1') "[IO.File]::WriteAllText('$mark', 'x'); function Join-Path { 'x' }; Export-ModuleMember -Function Join-Path"
  # The same marks in the registry of the user: what a prompt of UAC builds the environment from.
  Set-ItemProperty $userEnvironment COR_ENABLE_PROFILING '1'; Set-ItemProperty $userEnvironment COR_PROFILER '{11111111-2222-3333-4444-555555555555}'; Set-ItemProperty $userEnvironment COR_PROFILER_PATH 'C:\\none\\none.dll'
  $c = Run $env:ORWELL_POWERSHELL "-NoLogo -NoProfile -NonInteractive -Command [void](Join-Path 'C:\\' 'x'); exit 24"
  "control: exit $($c.Exit), profiler events $($c.Profiler), module loaded $($c.Module)"
  if ($c.Profiler -eq 0) { "NOTE the profiler mark does not show on this Windows: the profiler check below proves nothing" }
  if (-not $c.Module) { "NOTE the module mark does not show on this Windows: the module check below proves nothing" }
  $r = Run $file $arguments
  Check 'the exit code of the elevated part comes back through cmd.exe' ($r.Exit -eq 24) "exit $($r.Exit)"
  Check 'no profiler' ($r.Profiler -eq 0) "events $($r.Profiler)"
  Check 'no module of the user' (-not $r.Module)
} finally {
  Remove-ItemProperty $userEnvironment COR_ENABLE_PROFILING, COR_PROFILER, COR_PROFILER_PATH -ErrorAction SilentlyContinue
  Remove-Item $module -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $mark -ErrorAction SilentlyContinue
}
"$script:fails failures"
exit $script:fails`)
