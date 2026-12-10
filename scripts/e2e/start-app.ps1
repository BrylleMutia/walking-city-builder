# Makes sure this checkout's Metro is running and Expo Go is on the emulator.
# Flows open the project themselves (exp://localhost:<port>), so this only prepares.
#   -Port <n>   the Metro port (run.ps1 passes the one it resolved); default: Resolve-MetroPort
param([int]$Port = 0)
. "$PSScriptRoot\common.ps1"

$serial = Get-EmulatorSerial
if (-not $serial) { throw 'No emulator running. Run scripts/e2e/emulator.ps1 first.' }

$MetroPort = if ($Port) { $Port } else { Resolve-MetroPort }
if (-not (Test-Metro $MetroPort)) {
  $other = Get-MetroRoot $MetroPort
  if ($other) { throw "Port $MetroPort serves another checkout ($other). Unset E2E_METRO_PORT or pick a free port." }
  # A cold start answers /status in 13-26 s here (measured 2026-12-11, #136),
  # even with the CPU at 100%, but twice took over 2 minutes on a machine busy
  # with an emulator boot or another session's build. The wait ends as soon
  # as Metro answers, so a long deadline costs nothing when all is well; the
  # window closing ends it at once.
  $timeoutSec = 300
  if ($env:E2E_METRO_TIMEOUT) {
    if (-not [int]::TryParse($env:E2E_METRO_TIMEOUT, [ref]$timeoutSec) -or $timeoutSec -lt 1) {
      throw "E2E_METRO_TIMEOUT must be a number of seconds, not '$env:E2E_METRO_TIMEOUT'."
    }
  }
  $command = "npx expo start --go --port $MetroPort"
  Write-Host "Starting Metro for $ProjectRoot on port $MetroPort (in its own minimized window; waiting up to $timeoutSec s)..."
  # Keep it a real console window: if Expo ever finds the port taken, it asks
  # "Use port X instead?" there.
  $metro = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $command `
    -WorkingDirectory $ProjectRoot -WindowStyle Minimized -PassThru
  # Windows PowerShell reports no ExitCode unless the handle was opened while the process ran.
  $null = $metro.Handle
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $nextNote = 30
  while (-not (Test-Metro $MetroPort)) {
    $waited = [int]$clock.Elapsed.TotalSeconds
    if ($metro.HasExited) {
      throw ("Metro stopped after $waited s without answering on port $MetroPort (its window closed, exit code $($metro.ExitCode)). " +
        "To see why, run it in a terminal in $ProjectRoot`: $command")
    }
    if ($waited -ge $timeoutSec) {
      throw ("Metro did not answer on port $MetroPort within $timeoutSec s, but its window is still open (cmd.exe pid $($metro.Id)), so it is probably still starting on a busy machine. " +
        "Wait until that minimized window says 'Logs for your project will appear below.', then run the same e2e command again: it reuses this Metro. " +
        "To wait longer, set E2E_METRO_TIMEOUT (seconds).")
    }
    if ($waited -ge $nextNote) {
      Write-Host "Still waiting for Metro on port $MetroPort ($waited s)..."
      $nextNote += 30
    }
    Start-Sleep -Seconds 2
  }
  Write-Host ("Metro answered after {0:N0} s." -f $clock.Elapsed.TotalSeconds)
}
Write-Host "Metro for this checkout is running on port $MetroPort."

# Make the host's Metro port appear as localhost:<port> inside the emulator.
# Expo Go fails to download the bundle via the 10.0.2.2 host alias on this
# emulator image, but loads instantly over adb reverse. Mappings reset when the
# emulator restarts, so set it every run.
[void](Invoke-AdbChecked -AdbArgs @('-s', $serial, 'reverse', "tcp:$MetroPort", "tcp:$MetroPort"))

# Expo Go must match the project's SDK, or it shows "Project is incompatible".
# Ask Expo which Expo Go build goes with this SDK and install it if the emulator has another.
$sdkMajor = ((Get-Content (Join-Path $ProjectRoot 'node_modules\expo\package.json') -Raw | ConvertFrom-Json).version -split '\.')[0]
$versions = (Invoke-RestMethod -Uri 'https://api.expo.dev/v2/versions/latest' -TimeoutSec 20).data
$sdkInfo = $versions.sdkVersions."$sdkMajor.0.0"
if (-not $sdkInfo -or -not $sdkInfo.androidClientUrl) { throw "Expo has no Expo Go build listed for SDK $sdkMajor." }

$installed = ((Invoke-Adb -AdbArgs @('-s', $serial, 'shell', 'dumpsys', 'package', 'host.exp.exponent') -TimeoutSec 60).Output -split "`r?`n" |
  Select-String 'versionName=' | Select-Object -First 1)
$installedVersion = if ($installed) { ($installed.ToString() -split '=')[1].Trim() } else { 'none' }

if ($installedVersion -ne $sdkInfo.androidClientVersion) {
  Write-Host "Expo Go on the emulator is $installedVersion; installing $($sdkInfo.androidClientVersion) for SDK $sdkMajor..."
  $apk = Join-Path $env:TEMP "Expo-Go-$($sdkInfo.androidClientVersion).apk"
  if (-not (Test-Path $apk)) { Invoke-WebRequest -Uri $sdkInfo.androidClientUrl -OutFile $apk -UseBasicParsing }
  $install = Invoke-Adb -AdbArgs @('-s', $serial, 'install', '-r', $apk) -TimeoutSec 300
  if ($install.Output) { Write-Host $install.Output }
  if ($install.ExitCode -ne 0) { throw "Installing Expo Go failed: $($install.Error)" }
}
Write-Host "Expo Go $($sdkInfo.androidClientVersion) is on the emulator."
