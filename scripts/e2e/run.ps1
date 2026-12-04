# One command for the whole end-to-end suite:
#   emulator -> Metro + Expo Go -> Maestro flows -> screenshots, report and logcat in e2e-artifacts/<run>/
#
#   npm run e2e
#   npm run e2e -- -Flow 03-buy-and-open.yaml     (one flow; it may depend on state from earlier ones)
#   npm run e2e -- -Headless                       (no emulator window)
#   npm run e2e -- -FullMotion                     (keep the emulator's animations on; for changes to animation)
param(
  [string]$Avd = 'Pixel_10_Pro',
  [switch]$Headless,
  [string]$Flow,
  [switch]$FullMotion
)
. "$PSScriptRoot\common.ps1"

if (-not (Test-Path $Maestro)) {
  throw "Maestro not found. Install it from https://github.com/mobile-dev-inc/maestro/releases (see e2e/README.md)."
}

& "$PSScriptRoot\emulator.ps1" -Avd $Avd -Headless:$Headless
& "$PSScriptRoot\start-app.ps1"
$serial = Get-EmulatorSerial

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$out = Join-Path $ProjectRoot "e2e-artifacts\$stamp"
New-Item -ItemType Directory -Force -Path $out | Out-Null

$flows = Join-Path $ProjectRoot 'e2e\flows'
$target = if ($Flow) { Join-Path $flows $Flow } else { $flows }
$metroUrl = "exp://localhost:$MetroPort"

# --- Reduced motion -------------------------------------------------------
# Maestro waits for the screen to stop changing before and after every tap and
# swipe. The app's ambient loops (breathing arrows, carousel, Skia effects)
# never stop, so each step idled up to its timeout. They all honour reduced
# motion, which Android switches on when the animation scales are 0. The old
# values go to a file first, so a run that gets killed is undone by the next.
$scaleNames = 'animator_duration_scale', 'transition_animation_scale', 'window_animation_scale'
$savedScales = Join-Path $env:TEMP 'stridewood-e2e-motion.txt'
# Expo Go's pid and the motion mode it started under, written after each run.
$appState = Join-Path $env:TEMP 'stridewood-e2e-app.txt'
$mode = if ($FullMotion) { 'full' } else { 'reduced' }

function Get-AdbText([string[]]$AdbArgs) {
  return (& $Adb -s $serial shell @AdbArgs | Out-String).Trim()
}

function Restore-Scales {
  if (-not (Test-Path $savedScales)) { return }
  foreach ($line in Get-Content $savedScales) {
    $parts = $line -split '=', 2
    if ($parts.Count -ne 2) { continue }
    # 'null' means the setting was never set: delete it rather than writing 0 or 1.
    if ($parts[1] -eq 'null' -or $parts[1] -eq '') {
      & $Adb -s $serial shell settings delete global $parts[0] | Out-Null
    } else {
      & $Adb -s $serial shell settings put global $parts[0] $parts[1] | Out-Null
    }
  }
  Remove-Item $savedScales
  Write-Host 'Animation scales restored.'
}

function Get-AppPid { return Get-AdbText @('pidof', 'host.exp.exponent') }

$code = 1
try {
  # A file left by a killed run holds the real old values: restore them first.
  Restore-Scales
  if (-not $FullMotion) {
    $lines = foreach ($name in $scaleNames) { "$name=$(Get-AdbText @('settings', 'get', 'global', $name))" }
    $lines | Set-Content -Encoding ascii $savedScales
    foreach ($name in $scaleNames) { & $Adb -s $serial shell settings put global $name 0 | Out-Null }
    Write-Host 'Reduced motion on (animation scales 0). Use -FullMotion to keep animations.'
  }

  # The app reads reduced motion once, when its JS starts (Reanimated's
  # useReducedMotion), so an Expo Go started under the other mode, or one this
  # script didn't see, is restarted once before the flows. When Expo Go isn't
  # running, the flows open it themselves.
  $appPid = Get-AppPid
  $last = if (Test-Path $appState) { (Get-Content $appState -Raw).Trim() } else { '' }
  if ($appPid -and $last -ne "$appPid $mode") {
    Write-Host "Restarting Expo Go so it picks up $mode motion..."
    & $Maestro --device $serial test (Join-Path $flows 'shared\open-app.yaml') `
      -e "METRO_URL=$metroUrl" -e 'COLD=true' `
      --test-output-dir (Join-Path $out 'cold-start') `
      --no-ansi
    if ($LASTEXITCODE -ne 0) { throw 'Restarting Expo Go failed (see cold-start in the artifacts).' }
  }

  & $Adb -s $serial logcat -c
  Write-Host "Running Maestro on $serial -> $out"
  & $Maestro --device $serial test $target `
    -e "METRO_URL=$metroUrl" `
    --test-output-dir $out `
    --format JUNIT --output (Join-Path $out 'report.xml') `
    --no-ansi
  $code = $LASTEXITCODE
} finally {
  $appPid = Get-AppPid
  if ($appPid) { "$appPid $mode" | Set-Content -Encoding ascii $appState }
  elseif (Test-Path $appState) { Remove-Item $appState }
  Restore-Scales
}

# JS errors and native crashes from this run, for debugging.
& $Adb -s $serial logcat -d -v time 'ReactNativeJS:V' 'ReactNative:W' 'AndroidRuntime:E' '*:S' |
  Out-File -Encoding utf8 (Join-Path $out 'logcat.txt')

$shots = (Get-ChildItem -Path $out -Recurse -Filter *.png | Measure-Object).Count
$seconds = 0
$report = Join-Path $out 'report.xml'
if (Test-Path $report) {
  foreach ($case in ([xml](Get-Content $report -Raw)).SelectNodes('//testcase')) {
    Write-Host ('  {0,-22} {1,6:N0} s  {2}' -f $case.name, [double]$case.time, $case.status)
    $seconds += [double]$case.time
  }
}
Write-Host ''
Write-Host ('Artifacts: {0} ({1} screenshots, report.xml, logcat.txt); flows took {2:N0} s' -f $out, $shots, $seconds)
if ($code -ne 0) { Write-Host 'E2E FAILED' -ForegroundColor Red } else { Write-Host 'E2E PASSED' -ForegroundColor Green }
exit $code
