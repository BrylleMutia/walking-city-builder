# Shared paths for the e2e scripts. Dot-source it: . "$PSScriptRoot\common.ps1"

$ErrorActionPreference = 'Stop'

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

$Sdk = $env:ANDROID_HOME
if (-not $Sdk) { $Sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$Adb = Join-Path $Sdk 'platform-tools\adb.exe'
$Emulator = Join-Path $Sdk 'emulator\emulator.exe'
if (-not (Test-Path $Adb)) { throw "adb not found at $Adb. Install Android Studio's SDK platform-tools." }

$Maestro = (Get-Command maestro -ErrorAction SilentlyContinue).Source
if (-not $Maestro) { $Maestro = Join-Path $env:USERPROFILE '.maestro\bin\maestro.bat' }

# Keep Maestro quiet and private: no usage analytics, no promo banners.
$env:MAESTRO_CLI_NO_ANALYTICS = '1'
$env:MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED = 'true'

# Tests get their own local (non-tunnel) Metro, separate from the 8081 dev server
# you use with your phone. A tunnel-mode server sends the emulator over the
# internet, which fails, so the emulator always talks to this one directly.
# Several checkouts (git worktrees) share one emulator, and each needs a Metro
# serving its own code: 8082 when it is free or already ours, else the next
# port up to 8099 (Resolve-MetroPort). E2E_METRO_PORT picks one by hand.
$MetroPorts = 8082..8099

function Get-EmulatorSerial {
  $line = & $Adb devices | Select-String -Pattern '^(emulator-\d+)\s+device$' | Select-Object -First 1
  if ($line) { return $line.Matches[0].Groups[1].Value }
  return $null
}

# The project root a running Metro serves, from its /status reply; $null when
# nothing answers like Metro on that port.
function Get-MetroRoot([int]$Port) {
  try {
    $r = Invoke-WebRequest -Uri "http://localhost:$Port/status" -UseBasicParsing -TimeoutSec 3
    # Windows PowerShell returns this body as bytes, so match on the raw response text.
    if ($r.RawContent -notmatch 'packager-status:running') { return $null }
    $root = $r.Headers['X-React-Native-Project-Root']
    if (-not $root) { return '' }
    return [Uri]::UnescapeDataString($root)
  } catch { return $null }
}

# True when Metro on $Port serves this checkout (not another worktree).
function Test-Metro([int]$Port) {
  $root = Get-MetroRoot $Port
  if (-not $root) { return $false }
  return $root.TrimEnd('\') -eq $ProjectRoot.TrimEnd('\')
}

# The port for this checkout's Metro: E2E_METRO_PORT, else the first port in
# $MetroPorts already serving this checkout, else the first free one.
function Resolve-MetroPort {
  if ($env:E2E_METRO_PORT) { return [int]$env:E2E_METRO_PORT }
  $busy = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $MetroPorts -contains $_.LocalPort } |
    ForEach-Object { [int]$_.LocalPort })
  $free = $null
  foreach ($port in $MetroPorts) {
    if ($busy -contains $port) {
      if (Test-Metro $port) { return $port }
    } elseif ($null -eq $free) {
      $free = $port
    }
  }
  if ($null -eq $free) { throw "No free port for Metro in $($MetroPorts[0])-$($MetroPorts[-1]). Set E2E_METRO_PORT." }
  return $free
}
