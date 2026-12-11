# One command for the end-to-end flows:
#   emulator -> Metro + Expo Go -> Maestro flows -> screenshots, report and logcat in e2e-artifacts/<run>/
#
#   npm run e2e                                    (full suite)
#   npm run e2e -- -Flow 03-buy-and-open.yaml      (one flow, or a list: -Flow 03-buy-and-open,09-all-packs)
#   npm run e2e -- -Changed                        (the flows this branch's changes need, via flow-map.psd1)
#   npm run e2e -- -Smoke                          (the quick core, = -Tags smoke)
#   npm run e2e -- -Tags pack,city                 (flows with any of these tags)
#   npm run e2e -- -Changed -DryRun                (only print what would run and the estimate)
#   npm run e2e -- -Headless                       (no emulator window)
#   npm run e2e -- -FullMotion                     (keep the emulator's animations on; for changes to animation)
#   npm run e2e -- -IgnoreSlow                     (run even when the preflight's taps are slow)
param(
  [string]$Avd = 'Pixel_10_Pro',
  [switch]$Headless,
  [string[]]$Flow,
  [string[]]$Tags,
  [switch]$Smoke,
  [switch]$Changed,
  [string]$Base = 'origin/main',
  [switch]$DryRun,
  [switch]$FullMotion,
  [switch]$IgnoreSlow
)
. "$PSScriptRoot\common.ps1"

# --- What to run ------------------------------------------------------------
# npm passes '-Flow a,b' as one string: split lists on commas ourselves.
$Flow = @($Flow | ForEach-Object { $_ -split ',' } | ForEach-Object { ($_.Trim()) -replace '\.yaml$', '' } | Where-Object { $_ })
$Tags = @($Tags | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
if ($Smoke) { $Tags = @($Tags) + 'smoke' }
$modes = [int]($Flow.Count -gt 0) + [int]($Tags.Count -gt 0) + [int][bool]$Changed
if ($modes -gt 1) {
  throw 'Pick one of -Flow, -Tags/-Smoke or -Changed.'
}

$map = Import-PowerShellDataFile (Join-Path $PSScriptRoot 'flow-map.psd1')
$allFlows = @(Get-Flows)
$allNames = @($allFlows | ForEach-Object { $_.Name })
$selected = $allNames
$why = @{}

if ($Flow.Count) {
  $unknown = @($Flow | Where-Object { $allNames -notcontains $_ })
  if ($unknown.Count) { throw "No flow named $($unknown -join ', '). Flows: $($allNames -join ', ')" }
  $selected = $Flow
} elseif ($Tags.Count) {
  $selected = @($allFlows | Where-Object { @($_.Tags | Where-Object { $Tags -contains $_ }).Count } | ForEach-Object { $_.Name })
  if (-not $selected.Count) {
    $known = $allFlows | ForEach-Object { $_.Tags } | Sort-Object -Unique
    throw "No flow has the tag(s) $($Tags -join ', '). Tags: $($known -join ', ')"
  }
  foreach ($f in $allFlows) {
    $hit = @($f.Tags | Where-Object { $Tags -contains $_ })
    if ($hit.Count) { $why[$f.Name] = @("tag $($hit -join ', ')") }
  }
} elseif ($Changed) {
  $files = @(Get-ChangedFiles $Base)
  Write-Host "Changed since $Base (branch, uncommitted and untracked): $($files.Count) file(s)"
  $pick = Select-ChangedFlows $allFlows $files $map
  foreach ($line in $pick.Lines) { Write-Host "  $line" }
  Write-Host ''
  if ($pick.All) {
    Write-Host 'A change touches config, navigation, the store or sync: running the full suite.'
  } elseif (-not $pick.Flows.Count) {
    Write-Host 'No flow covers these changes; nothing to run. (typecheck, lint and unit tests still apply.)'
    exit 0
  } else {
    $selected = $pick.Flows
    $why = $pick.Why
  }
}
$full = ($selected.Count -eq $allNames.Count) -and -not $Flow.Count

# --- Estimate ---------------------------------------------------------------
$estimates = @(Get-FlowEstimate $selected $map -Alone:($selected.Count -eq 1))
$estimateOf = @{}
foreach ($e in $estimates) { $estimateOf[$e.Name] = $e.Seconds }
$flowSeconds = ($estimates | Measure-Object -Property Seconds -Sum).Sum
$estimateTotal = $flowSeconds + $map.SetupSeconds
$label = if ($full) { 'full suite' } else { "$($selected.Count) of $($allNames.Count)" }
Write-Host "Flows to run ($label), estimated from e2e-artifacts history since $($map.HistorySince) or the AGENTS.md table:"
foreach ($e in $estimates) {
  $reason = ''
  if ($why.ContainsKey($e.Name)) {
    $r = @($why[$e.Name])
    $reason = '  <- ' + (($r | Select-Object -First 2) -join '; ')
    if ($r.Count -gt 2) { $reason += " (+$($r.Count - 2) more)" }
  }
  Write-Host ('  {0,-22} {1,7}  ({2}){3}' -f $e.Name, "~$($e.Seconds) s", $e.Source, $reason)
}
Write-Host ('  + setup ~{0} s (+~{1} s when Expo Go has to restart)' -f $map.SetupSeconds, $map.RestartSeconds)
Write-Host "Estimate: ~$(Format-Duration $estimateTotal)"

$motionFlows = @($allFlows | Where-Object { $selected -contains $_.Name -and $_.Tags -contains 'motion' } | ForEach-Object { $_.Name })
if ($motionFlows.Count -and -not $FullMotion) {
  Write-Host "Hint: motion flows selected ($($motionFlows -join ', ')). If this change touched animation, also run them with -FullMotion." -ForegroundColor Yellow
}
Write-Host ''
if ($DryRun) {
  Write-Host 'Dry run: nothing started.'
  exit 0
}
$clock = [Diagnostics.Stopwatch]::StartNew()

if (-not (Test-Path $Maestro)) {
  throw "Maestro not found. Install it from https://github.com/mobile-dev-inc/maestro/releases (see e2e/README.md)."
}

Assert-NoMaestroRun

& "$PSScriptRoot\emulator.ps1" -Avd $Avd -Headless:$Headless
$MetroPort = Resolve-MetroPort
& "$PSScriptRoot\start-app.ps1" -Port $MetroPort
$serial = Get-EmulatorSerial

# --- Network (#142) ---------------------------------------------------------
# Right after a boot the emulator can be up before its network is. The app then
# opens offline, can't tell which account it is on, and the guest check used to
# fail with a misleading "sign out of the email account". Wait for the game
# server first. (nc is in the emulator's toybox; ~0.5 s when online.)
$serverHost = Get-GameServerHost
if ($serverHost) {
  $netClock = [Diagnostics.Stopwatch]::StartNew()
  $online = $false
  $waiting = $false
  while ($true) {
    $probe = Invoke-Adb -AdbArgs @('-s', $serial, 'shell', 'nc', '-z', '-w', '3', $serverHost, '443') -TimeoutSec 10
    if ($probe.ExitCode -eq 0) { $online = $true; break }
    if ($netClock.Elapsed.TotalSeconds -ge 60) { break }
    if (-not $waiting) { Write-Host "Waiting for the emulator's network (it can't reach $serverHost yet; up to 60 s)..."; $waiting = $true }
    Start-Sleep -Seconds 2
  }
  if (-not $online) {
    throw ("The emulator has no network yet: it couldn't reach the game server ($serverHost`:443) for 60 s. " +
      "Check this computer's internet connection; if that works, cold-boot the emulator (npm run e2e:emulator -- -ColdBoot) and run again.")
  }
  if ($waiting) { Write-Host ('Network up after {0:N0} s.' -f $netClock.Elapsed.TotalSeconds) }
} else {
  Write-Warning 'No EXPO_PUBLIC_SUPABASE_URL in .env: skipping the network check.'
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$out = Join-Path $ProjectRoot "e2e-artifacts\$stamp"
New-Item -ItemType Directory -Force -Path $out | Out-Null

$flows = $FlowsDir
# The full suite runs the folder (config.yaml's order, stops at the first
# failure). A subset is passed as files in the order chosen above: Maestro
# 2.12.1 applies flowsOrder only when the selected flows are its exact first
# entries, else it runs them in folder order. -Tags also goes to Maestro.
# The outer @() matters: an 'if' used as a value unrolls a one-element array
# into a plain string, and splatting a string passes it one character per
# argument (the full suite's folder or a single -Flow reached Maestro as 'C', ':', ...).
$targets = @(if ($full) { $flows } else { $selected | ForEach-Object { Join-Path $flows "$_.yaml" } })
$tagArgs = @(if ($Tags.Count -and -not $full) { '--include-tags', ($Tags -join ',') })
$metroUrl = "exp://localhost:$MetroPort"

# --- Reduced motion -------------------------------------------------------
# Maestro waits for the screen to stop changing before and after every tap and
# swipe. The app's ambient loops (breathing arrows, carousel, Skia effects)
# never stop, so each step idled up to its timeout. They all honour reduced
# motion, which Android switches on when the animation scales are 0. The old
# values go to a file first, so a run that gets killed is undone by the next
# (Restore-AnimationScales in common.ps1 keeps the file until they're back).
$savedScales = Join-Path $env:TEMP 'stridewood-e2e-motion.txt'
# Expo Go's pid, the motion mode it started under and the bundle it loaded
# (Metro URL + checkout, the Metro process and the commit), written after each
# run. A Metro restart or a new commit in the same checkout can leave Expo Go on
# a bundle Fast Refresh never replaces (#143: a branch switch kept the old
# testIDs). Uncommitted edits aren't in it: a running Metro delivers those.
$appState = Join-Path $env:TEMP 'stridewood-e2e-app.txt'
$mode = if ($FullMotion) { 'full' } else { 'reduced' }
$metroPid = (Get-NetTCPConnection -LocalPort $MetroPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
$head = (& git -C $ProjectRoot rev-parse HEAD 2>$null)
$stampParts = [ordered]@{ motion = $mode; bundle = "$metroUrl $ProjectRoot"; metro = "pid $metroPid"; commit = "$head" }
function Get-AppStamp([string]$AppPid) {
  return (@("app=$AppPid") + @($stampParts.Keys | ForEach-Object { "$_=$($stampParts[$_])" })) -join '|'
}
# Why a saved stamp doesn't match: the parts that changed, for the restart message.
function Get-StampChange([string]$Last, [string]$AppPid) {
  $old = @{}
  foreach ($part in $Last -split '\|') { $kv = $part -split '=', 2; if ($kv.Count -eq 2) { $old[$kv[0]] = $kv[1] } }
  if (-not $old.Count) { return 'no stamp from an earlier run' }
  $changed = @(if ($old['app'] -ne $AppPid) { 'Expo Go restarted outside a run' })
  $changed += @($stampParts.Keys | Where-Object { $old[$_] -ne $stampParts[$_] } | ForEach-Object { "$_ changed" })
  return $changed -join ', '
}

function Get-AdbText([string[]]$AdbArgs, [int]$TimeoutSec = 15) {
  return Invoke-AdbChecked -AdbArgs (@('-s', $serial, 'shell') + $AdbArgs) -TimeoutSec $TimeoutSec
}

# pidof exits 1 when the app isn't running: that's an empty answer, not an error.
function Get-AppPid { return (Invoke-Adb -AdbArgs @('-s', $serial, 'shell', 'pidof', 'host.exp.exponent')).Output }

$code = 1
$restored = $true
try {
  # A file left by a killed run holds the real old values: restore them first.
  # If that fails the emulator isn't answering properly, and reading the scales
  # now would save the 0s over the real values.
  if (-not (Restore-AnimationScales $serial $savedScales)) {
    throw "The animation scales from an earlier run couldn't be restored (see the warning above). Check the emulator, then run again."
  }
  if (-not $FullMotion) {
    $lines = foreach ($name in $ScaleNames) { "$name=$(Get-AdbText @('settings', 'get', 'global', $name))" }
    $lines | Set-Content -Encoding ascii $savedScales
    foreach ($name in $ScaleNames) { [void](Get-AdbText @('settings', 'put', 'global', $name, '0')) }
    Write-Host 'Reduced motion on (animation scales 0). Use -FullMotion to keep animations.'
  }

  # The app reads reduced motion once, when its JS starts (Reanimated's
  # useReducedMotion), so an Expo Go started under the other mode is restarted
  # once before the flows. So is one showing another checkout's bundle (another
  # worktree's run, on its own Metro port), one whose Metro restarted or whose
  # checkout moved to another commit since (#143), or one this script didn't see:
  # ensure-open.yaml reuses any app that shows its tabs. When Expo Go isn't
  # running, the flows open it themselves.
  # Guest only (#132): the flows reset the player, spend Wood and delete cities,
  # and on 2026-12-10 they wiped a real email account this way. ensure-open.yaml
  # ends with shared/guest-guard.yaml, so running it here, before the flows, stops
  # the whole run on anything but a guest.
  # preflight.yaml = ensure-open.yaml (ending in the guest guard) + one timed tap.
  $guestMsg = 'Stopped before any flow: the app must be open on a GUEST account. If it is signed in to an email account, sign out first (Profile > Account > Sign out). See {0} in the artifacts.'
  $offlineMsg = "Stopped before any flow: the app is offline (its 'Offline' chip shows), so it can't confirm it is on a guest account. The emulator reached the game server a moment ago; check this computer's connection and run again. See {0} in the artifacts."
  function Invoke-Preflight([string]$Name, [switch]$Cold) {
    $coldArgs = @(if ($Cold) { '-e', 'COLD=true' })
    & $Maestro --device $serial test (Join-Path $flows 'shared\preflight.yaml') `
      -e "METRO_URL=$metroUrl" @coldArgs `
      --test-output-dir (Join-Path $out $Name) `
      --no-ansi | Out-Host
    return ($LASTEXITCODE -eq 0)
  }
  # Maestro's output goes to the console, not into the function's return value.
  # Only after a failed guest check: is it the offline chip?
  function Test-AppOffline([string]$Name) {
    & $Maestro --device $serial test (Join-Path $flows 'shared\offline-check.yaml') `
      --test-output-dir (Join-Path $out $Name) `
      --no-ansi | Out-Null
    return ($LASTEXITCODE -eq 0)
  }
  $appPid = Get-AppPid
  $last = if (Test-Path $appState) { (Get-Content $appState -Raw).Trim() } else { '' }
  $preflight = 'guest-check'
  if ($appPid -and $last -ne (Get-AppStamp $appPid)) {
    Write-Host "Restarting Expo Go on this checkout's bundle ($metroUrl) with $mode motion ($(Get-StampChange $last $appPid))..."
    $preflight = 'cold-start'
    $ok = Invoke-Preflight $preflight -Cold
  } else {
    Write-Host 'Checking the app is on a guest account...'
    $ok = Invoke-Preflight $preflight
  }
  if (-not $ok -and (Test-AppOffline "$preflight-offline")) {
    # An app that opened before the network did stays offline until it's
    # reopened. The network is up now (checked above): restart it once.
    Write-Host 'The app is offline: restarting Expo Go once now that the network is up...'
    $preflight = 'offline-restart'
    $ok = Invoke-Preflight $preflight -Cold
    if (-not $ok -and (Test-AppOffline "$preflight-offline")) { throw ($offlineMsg -f $preflight) }
  }
  if (-not $ok) { throw ($guestMsg -f $preflight) }

  # Slow taps (#138, #142): a degraded emulator taps in ~10 s instead of ~3.5 s,
  # and the flows then fail on timing after many minutes. Stop now instead.
  $probeTaps = @(Get-TapSeconds (Join-Path $out $preflight))
  if ($probeTaps.Count) {
    $probeMedian = Get-Median $probeTaps
    Write-Host ('Preflight taps: median {0:N1} s over {1} tap(s).' -f $probeMedian, $probeTaps.Count)
    if ($probeMedian -gt $SlowTapSeconds) {
      Save-EmulatorDiagnostics $serial (Join-Path $out 'slow-diagnostics.txt')
      $slowMsg = ('Maestro taps are slow (median {0:N1} s, healthy ~3.5 s): the emulator may be degraded, and the flows would fail on timing. ' +
        'Cold-boot it (npm run e2e:emulator -- -ColdBoot) and run again. Its state is in slow-diagnostics.txt in the artifacts.') -f $probeMedian
      if ($IgnoreSlow) { Write-Host "$slowMsg Running anyway (-IgnoreSlow)." -ForegroundColor Yellow }
      else { throw "Stopped before any flow. $slowMsg To run anyway, add -IgnoreSlow." }
    }
  }

  [void](Invoke-AdbChecked -AdbArgs @('-s', $serial, 'logcat', '-c'))
  Write-Host "Running Maestro on $serial -> $out"
  & $Maestro --device $serial test @targets @tagArgs `
    -e "METRO_URL=$metroUrl" `
    --test-output-dir $out `
    --format JUNIT --output (Join-Path $out 'report.xml') `
    --no-ansi
  $code = $LASTEXITCODE
} finally {
  # Nothing here may throw before the scales are restored: an adb call that
  # times out is reported and skipped.
  try {
    $appPid = Get-AppPid
    if ($appPid) { Get-AppStamp $appPid | Set-Content -Encoding utf8 $appState }
    elseif (Test-Path $appState) { Remove-Item $appState }
  } catch {
    Write-Warning "Couldn't read Expo Go's pid: $($_.Exception.Message)"
    if (Test-Path $appState) { Remove-Item $appState }
  }
  $restored = Restore-AnimationScales $serial $savedScales
}

# JS errors and native crashes from this run, for debugging.
try {
  $log = Invoke-Adb -AdbArgs @('-s', $serial, 'logcat', '-d', '-v', 'time', 'ReactNativeJS:V', 'ReactNative:W', 'AndroidRuntime:E', '*:S') -TimeoutSec 60
  $log.Output | Out-File -Encoding utf8 (Join-Path $out 'logcat.txt')
} catch {
  Write-Warning "No logcat saved: $($_.Exception.Message)"
}

$shots = (Get-ChildItem -Path $out -Recurse -Filter *.png | Measure-Object).Count
$seconds = 0
$report = Join-Path $out 'report.xml'
if (Test-Path $report) {
  Write-Host ('  {0,-22} {1,8} {2,10}  {3}' -f 'flow', 'actual', 'estimate', 'status')
  foreach ($case in ([xml](Get-Content $report -Raw)).SelectNodes('//testcase')) {
    $est = if ($estimateOf.ContainsKey($case.name)) { '~{0} s' -f $estimateOf[$case.name] } else { '-' }
    Write-Host ('  {0,-22} {1,6:N0} s {2,10}  {3}' -f $case.name, [double]$case.time, $est, $case.status)
    $seconds += [double]$case.time
  }
}
Write-Host ''
Write-Host ('Artifacts: {0} ({1} screenshots, report.xml, logcat.txt); flows took {2:N0} s (estimate ~{3} s)' -f $out, $shots, $seconds, $flowSeconds)
Write-Host "Total: $(Format-Duration $clock.Elapsed.TotalSeconds) (estimate ~$(Format-Duration $estimateTotal))"
# Slow taps on every screen mean the emulator, not the app: such a run also
# fails checks on short-lived text like toasts (#138).
$taps = @(Get-TapSeconds $out)
if ($taps.Count) {
  $tapMedian = Get-Median $taps
  Write-Host ('Taps: median {0:N1} s over {1} taps' -f $tapMedian, $taps.Count)
  if ($tapMedian -gt $SlowTapSeconds) {
    $diag = Join-Path $out 'slow-diagnostics.txt'
    if (-not (Test-Path $diag)) { Save-EmulatorDiagnostics $serial $diag }
    Write-Host ('Maestro taps are slow (median {0:N1} s): the emulator may be degraded. Cold-boot it (npm run e2e:emulator -- -ColdBoot) and run again before reading failures as app bugs.' -f $tapMedian) -ForegroundColor Yellow
  }
}
if ($code -ne 0) { Write-Host 'E2E FAILED' -ForegroundColor Red } else { Write-Host 'E2E PASSED' -ForegroundColor Green }
if (-not $restored) {
  # The flows may have passed, but the emulator is left in reduced motion.
  Write-Host "Animation scales NOT restored: the emulator is still in reduced motion (kept $savedScales for the next run)." -ForegroundColor Red
  if ($code -eq 0) { $code = 1 }
}
exit $code
