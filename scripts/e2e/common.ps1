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

# --- adb with a timeout ---------------------------------------------------
# A wedged adb server (seen: 'adb devices' never answers) or a frozen emulator
# makes adb wait forever, which hung whole runs silently. Every adb call goes
# through Invoke-Adb: it waits for the process to exit (not for its output to
# end, which a child holding the pipe could delay), then kills it on timeout.

$AdbFixHint = "The usual cause is a closed Metro that Expo Go still uses: run the e2e command again, it clears that tunnel itself (#144). Otherwise restart the adb server with 'adb kill-server' (the next adb call starts it again; if it hangs too, end adb.exe in Task Manager), or cold-boot the emulator: npm run e2e:emulator -- -ColdBoot"

function ConvertTo-ProcessArg([string]$Arg) {
  if ($Arg -eq '') { return '""' }
  if ($Arg -notmatch '[\s"]') { return $Arg }
  # Windows argv rules: double the backslashes before a quote or the closing quote.
  $escaped = ($Arg -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1'
  return '"' + $escaped + '"'
}

# Runs adb with $AdbArgs. Returns Output (stdout, trimmed), Error (stderr) and
# ExitCode; a non-zero exit is for the caller to judge. Throws when adb hasn't
# exited after $TimeoutSec seconds.
function Invoke-Adb {
  param(
    [Parameter(Mandatory)][string[]]$AdbArgs,
    [int]$TimeoutSec = 15
  )
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $Adb
  $psi.Arguments = ($AdbArgs | ForEach-Object { ConvertTo-ProcessArg $_ }) -join ' '
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $proc = [System.Diagnostics.Process]::Start($psi)
  # Read both pipes at once, so a full stderr can't stall a process writing stdout.
  $outTask = $proc.StandardOutput.ReadToEndAsync()
  $errTask = $proc.StandardError.ReadToEndAsync()
  if (-not $proc.WaitForExit($TimeoutSec * 1000)) {
    try { $proc.Kill() } catch { }
    throw "adb $($AdbArgs -join ' ') did not answer within $TimeoutSec s. $AdbFixHint"
  }
  # The process has exited; give the readers a moment to drain what is left.
  [void][System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]@($outTask, $errTask), 5000)
  $output = if ($outTask.IsCompleted) { $outTask.Result } else { '' }
  $errors = if ($errTask.IsCompleted) { $errTask.Result } else { '' }
  return [pscustomobject]@{ Output = $output.Trim(); Error = $errors.Trim(); ExitCode = $proc.ExitCode }
}

# Like Invoke-Adb, but throws when adb exits non-zero, and returns the output.
function Invoke-AdbChecked {
  param(
    [Parameter(Mandatory)][string[]]$AdbArgs,
    [int]$TimeoutSec = 15
  )
  $r = Invoke-Adb -AdbArgs $AdbArgs -TimeoutSec $TimeoutSec
  if ($r.ExitCode -ne 0) {
    $detail = (@($r.Error, $r.Output) | Where-Object { $_ }) -join ' '
    throw "adb $($AdbArgs -join ' ') failed (exit $($r.ExitCode)): $detail"
  }
  return $r.Output
}

function Get-EmulatorSerial {
  # A timeout here means the adb server itself is stuck: Invoke-Adb throws.
  $r = Invoke-Adb -AdbArgs @('devices') -TimeoutSec 20
  $line = $r.Output -split "`r?`n" | Select-String -Pattern '^(emulator-\d+)\s+device$' | Select-Object -First 1
  if ($line) { return $line.Matches[0].Groups[1].Value }
  return $null
}

# --- Stale adb reverse tunnels (#144) ---------------------------------------
# start-app.ps1 maps the emulator's localhost:<port> to Metro on the host with
# 'adb reverse'. When that Metro is closed while Expo Go still uses it, Expo Go
# retries about once a second, and the adb server answers each retry by
# connecting to the closed host port. Windows refuses a connect to a closed
# localhost port only after ~2 s, and adb waits that out before serving anything
# else, so every adb command (and Maestro, which talks through adb) stalls, then
# hangs. Seen 2026-12-11: 'adb devices' timed out, the adb server stuck in
# SYN_SENT to 127.0.0.1:8082 with no Metro on 8082; a listener on 8082 brought
# it back at once. This removes such tunnels. A tunnel to a port nothing listens
# on serves no one, so it is safe on a shared emulator.
function Clear-StaleReverse {
  $listening = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.LocalPort } | Sort-Object -Unique)
  $server = Get-NetTCPConnection -LocalPort 5037 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  $stuck = @()
  if ($server) {
    $stuck = @(Get-NetTCPConnection -OwningProcess $server.OwningProcess -State SynSent -ErrorAction SilentlyContinue |
      Where-Object { $listening -notcontains [int]$_.RemotePort -and [System.Net.IPAddress]::IsLoopback([System.Net.IPAddress]::Parse($_.RemoteAddress)) } |
      Sort-Object RemotePort -Unique)
  }
  # While adb is stuck on a port, hold that port open: the system accepts the
  # connects into the listener's backlog, so adb gets through at once and
  # answers the commands below.
  $holds = @(foreach ($c in $stuck) {
    try {
      $l = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Parse($c.RemoteAddress), [int]$c.RemotePort)
      $l.Start()
      Write-Host "adb is stuck connecting to port $($c.RemotePort), where nothing listens any more (a closed Metro): holding it open to clear the tunnel..."
      $l
    } catch { }
  })
  try {
    $serial = Get-EmulatorSerial
    if (-not $serial) { return }
    $list = (Invoke-Adb -AdbArgs @('-s', $serial, 'reverse', '--list')).Output
    foreach ($line in $list -split "`r?`n") {
      # '<transport> tcp:<device port> tcp:<host port>'
      if ($line -notmatch '(tcp:\d+)\s+tcp:(\d+)\s*$') { continue }
      $device = $Matches[1]
      $hostPort = [int]$Matches[2]
      if ($listening -contains $hostPort) { continue }
      [void](Invoke-Adb -AdbArgs @('-s', $serial, 'reverse', '--remove', $device))
      Write-Host "Removed a stale adb reverse tunnel to host port $hostPort (nothing listens there; it stalls adb while Expo Go retries it)."
    }
  } catch {
    # Best effort: the caller's own adb calls report a server that still hangs.
  } finally {
    foreach ($l in $holds) { $l.Stop() }
  }
}

# Every checkout's runs share one emulator: two Maestro runs at once tap over
# each other and both fail, and a cold boot would pull the device from under a
# run. (Maestro runs as java.exe with this main class.)
function Assert-NoMaestroRun {
  $running = @(Get-CimInstance Win32_Process -Filter "Name = 'java.exe'" |
    Where-Object { $_.CommandLine -match 'maestro\.cli\.AppKt' })
  if ($running.Count -gt 0) {
    throw "Another Maestro run is using the emulator (java.exe pid $($running[0].ProcessId)). Wait for it to finish, then run again."
  }
}

# --- Animation scales (run.ps1's reduced motion) ----------------------------
$ScaleNames = 'animator_duration_scale', 'transition_animation_scale', 'window_animation_scale'

# Puts back the animation scales saved in $Path (lines 'name=value', 'null' =
# the setting didn't exist). Removes the file only when every value was written
# and reads back as saved; otherwise keeps it for the next run and warns.
# Returns $true when nothing is left to restore.
function Restore-AnimationScales([string]$Serial, [string]$Path) {
  if (-not (Test-Path $Path)) { return $true }
  $failed = @()
  $saved = @()
  foreach ($line in Get-Content $Path) {
    $parts = $line -split '=', 2
    if ($parts.Count -ne 2) { continue }
    $name = $parts[0]
    $value = $parts[1]
    if ($value -eq '') { $value = 'null' }
    $saved += [pscustomobject]@{ Name = $name; Value = $value }
    try {
      if (-not $Serial) { throw 'no emulator connected' }
      # 'null' means the setting was never set: delete it rather than writing 0 or 1.
      $write = if ($value -eq 'null') { @('settings', 'delete', 'global', $name) } else { @('settings', 'put', 'global', $name, $value) }
      [void](Invoke-AdbChecked -AdbArgs (@('-s', $Serial, 'shell') + $write))
      # adb shell can exit 0 even when the command on the device didn't run: read it back.
      $now = Invoke-AdbChecked -AdbArgs @('-s', $Serial, 'shell', 'settings', 'get', 'global', $name)
      if ($now -ne $value) { throw "reads back '$now'" }
    } catch {
      # The adb hint is printed once below, not once per scale.
      $failed += "$name=$value ($($_.Exception.Message.Replace(" $AdbFixHint", '')))"
    }
  }
  if ($failed.Count) {
    Write-Warning ("Could not restore the emulator's animation scales; it stays in reduced motion. " +
      "Kept $Path so the next run restores them. Failed: $($failed -join '; '). $AdbFixHint")
    $byHand = @($saved | Where-Object { $_.Value -ne 'null' } | ForEach-Object { "adb shell settings put global $($_.Name) $($_.Value)" })
    if ($byHand.Count) { Write-Warning "To restore by hand: $($byHand -join ' ; ')" }
    return $false
  }
  Remove-Item $Path
  Write-Host 'Animation scales restored.'
  return $true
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

# --- Flow selection and estimates (run.ps1) ---------------------------------

$FlowsDir = Join-Path $ProjectRoot 'e2e\flows'

# The top-level flows in config.yaml's order (any not listed there come after,
# by name), each with the tags from its header.
function Get-Flows {
  $listed = @()
  $inOrder = $false
  foreach ($line in Get-Content (Join-Path $FlowsDir 'config.yaml')) {
    if ($line -match '^\s*flowsOrder:') { $inOrder = $true; continue }
    if (-not $inOrder -or $line -match '^\s*(#.*)?$') { continue }
    if ($line -match '^\s*-\s*([\w.-]+)\s*$') { $listed += ($Matches[1] -replace '\.yaml$', '') }
    else { $inOrder = $false }
  }
  $names = @(Get-ChildItem $FlowsDir -Filter *.yaml | Where-Object { $_.Name -ne 'config.yaml' } |
    Sort-Object Name | ForEach-Object { $_.BaseName })
  $ordered = @($listed | Where-Object { $names -contains $_ }) + @($names | Where-Object { $listed -notcontains $_ })
  foreach ($name in $ordered) {
    $tags = @()
    $inTags = $false
    foreach ($line in Get-Content (Join-Path $FlowsDir "$name.yaml")) {
      if ($line -match '^---') { break }
      if ($line -match '^tags:') { $inTags = $true; continue }
      if ($inTags) {
        if ($line -match '^\s+-\s*(\S+)') { $tags += $Matches[1] } else { $inTags = $false }
      }
    }
    [pscustomobject]@{ Name = $name; Tags = $tags }
  }
}

# A path glob as a regex: '**' crosses folders, '*' and '?' stay inside one,
# '{a,b}' is either. Everything else is literal (so '(tabs)' just works).
function ConvertTo-GlobRegex([string]$Glob) {
  $re = ''
  $depth = 0
  $i = 0
  while ($i -lt $Glob.Length) {
    $c = [string]$Glob[$i]
    $next = if ($i + 1 -lt $Glob.Length) { [string]$Glob[$i + 1] } else { '' }
    if ($c -eq '*' -and $next -eq '*') {
      $after = if ($i + 2 -lt $Glob.Length) { [string]$Glob[$i + 2] } else { '' }
      if ($after -eq '/') { $re += '(?:.*/)?'; $i += 3 } else { $re += '.*'; $i += 2 }
      continue
    }
    if ($c -eq '*') { $re += '[^/]*' }
    elseif ($c -eq '?') { $re += '[^/]' }
    elseif ($c -eq '{') { $re += '(?:'; $depth++ }
    elseif ($c -eq '}' -and $depth -gt 0) { $re += ')'; $depth-- }
    elseif ($c -eq ',' -and $depth -gt 0) { $re += '|' }
    else { $re += [regex]::Escape($c) }
    $i++
  }
  return "^$re$"
}

function Get-GitLines {
  # safecrlf=false: no "LF will be replaced by CRLF" warnings on uncommitted files.
  $out = & git -C $ProjectRoot -c core.quotepath=off -c core.safecrlf=false @args
  if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed (run 'git fetch origin' if the base is missing)." }
  return @($out | Where-Object { $_ })
}

# Files this branch changed since it left $Base, plus uncommitted and untracked
# ones: everything the next commit or PR would hold.
function Get-ChangedFiles([string]$Base = 'origin/main') {
  $files = @(Get-GitLines diff --name-only "$Base...HEAD") +
    @(Get-GitLines diff --name-only HEAD) +
    @(Get-GitLines ls-files --others --exclude-standard)
  return @($files | Sort-Object -Unique)
}

# Top-level flows that call the sub-flow $Leaf (e.g. 'ensure-wood.yaml'),
# directly or through other sub-flows. Sub-flows name each other by file name.
function Get-SubflowCallers($Flows, [string]$Leaf) {
  $mentions = { param($Text, $Names) [bool]($Names | Where-Object { $Text -match ('(?<![\w-])' + [regex]::Escape($_)) }) }
  $affected = @($Leaf)
  $subflows = @(Get-ChildItem (Join-Path $FlowsDir 'shared') -Filter *.yaml)
  do {
    $added = $false
    foreach ($f in $subflows) {
      if ($affected -contains $f.Name) { continue }
      if (& $mentions (Get-Content $f.FullName -Raw) $affected) { $affected += $f.Name; $added = $true }
    }
  } while ($added)
  return @($Flows | Where-Object { & $mentions (Get-Content (Join-Path $FlowsDir "$($_.Name).yaml") -Raw) $affected } |
    ForEach-Object { $_.Name })
}

# Changed files -> flows, through flow-map.psd1's rules (first match wins).
# Returns All (full suite), Flows (names, in $Flows order), Why (flow -> reasons)
# and Lines (one per file: what it mapped to).
function Select-ChangedFlows($Flows, [string[]]$Files, $Map) {
  $rules = foreach ($r in $Map.Rules) {
    [pscustomobject]@{ Glob = $r.Glob; Regex = (ConvertTo-GlobRegex $r.Glob); Tags = @($r.Tags -split ',' | ForEach-Object { $_.Trim() }) }
  }
  $why = @{}
  $lines = @()
  $all = $false
  $add = { param($Name, $Reason) if (-not $why.ContainsKey($Name)) { $why[$Name] = @() }; $why[$Name] += $Reason }
  foreach ($file in $Files) {
    if ($file -match '^e2e/flows/([^/]+)\.yaml$' -and @($Flows | ForEach-Object { $_.Name }) -contains $Matches[1]) {
      $name = $Matches[1]
      & $add $name "$file (the flow itself)"
      $lines += "$file -> $name (the flow itself)"
      continue
    }
    if ($file -match '^e2e/flows/shared/([^/]+\.yaml)$') {
      $callers = @(Get-SubflowCallers $Flows $Matches[1])
      foreach ($name in $callers) { & $add $name "$file (sub-flow it calls)" }
      $lines += "$file -> flows that call it: $(if ($callers.Count) { $callers -join ', ' } else { 'none' })"
      continue
    }
    $rule = $rules | Where-Object { $file -match $_.Regex } | Select-Object -First 1
    if (-not $rule) { $lines += "$file -> no rule, no flows"; continue }
    if ($rule.Tags -contains 'ALL') { $all = $true; $lines += "$file -> ALL (rule $($rule.Glob))"; continue }
    if ($rule.Tags -contains 'none') { $lines += "$file -> no flows (rule $($rule.Glob))"; continue }
    $lines += "$file -> $($rule.Tags -join ', ') (rule $($rule.Glob))"
    foreach ($flow in $Flows) {
      $hit = @($flow.Tags | Where-Object { $rule.Tags -contains $_ })
      if ($hit.Count) { & $add $flow.Name "$file ($($hit -join ', '))" }
    }
  }
  $names = @($Flows | Where-Object { $why.ContainsKey($_.Name) } | ForEach-Object { $_.Name })
  return [pscustomobject]@{ All = $all; Flows = $names; Why = $why; Lines = $lines }
}

# Passing times per flow from e2e-artifacts/<yyyyMMdd-HHmmss>/report.xml, newest
# run first, ignoring runs before $Since (older flows took other times).
function Get-FlowHistory([string]$Since) {
  $history = @{}
  $root = Join-Path $ProjectRoot 'e2e-artifacts'
  if (-not (Test-Path $root)) { return $history }
  $since = ([datetime]$Since).ToString('yyyyMMdd')
  $runs = Get-ChildItem $root -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' -and $_.Name.Substring(0, 8) -ge $since } |
    Sort-Object Name -Descending
  foreach ($run in $runs) {
    $report = Join-Path $run.FullName 'report.xml'
    if (-not (Test-Path $report)) { continue }
    try { $xml = [xml](Get-Content $report -Raw) } catch { continue }
    foreach ($case in $xml.SelectNodes('//testcase')) {
      if ($case.status -ne 'SUCCESS') { continue }
      if (-not $history.ContainsKey($case.name)) { $history[$case.name] = @() }
      $history[$case.name] += [double]$case.time
    }
  }
  return $history
}

# Estimated seconds per flow: the median of its last 5 passing runs, else the
# table in flow-map.psd1 ($Alone picks the "run alone" column).
function Get-FlowEstimate([string[]]$Names, $Map, [switch]$Alone) {
  $history = Get-FlowHistory $Map.HistorySince
  foreach ($name in $Names) {
    $times = if ($history.ContainsKey($name)) { @($history[$name] | Select-Object -First 5) } else { @() }
    if ($times.Count) {
      $n = $times.Count
      $median = Get-Median $times
      $source = if ($n -eq 1) { 'history, 1 run' } else { "history, median of $n runs" }
      [pscustomobject]@{ Name = $name; Seconds = [int][math]::Round($median); Source = $source }
    } else {
      $pair = $Map.Seconds[$name]
      if ($pair) {
        $s = if ($Alone) { $pair[1] } else { $pair[0] }
        [pscustomobject]@{ Name = $name; Seconds = [int]$s; Source = 'table' }
      } else {
        [pscustomobject]@{ Name = $name; Seconds = 60; Source = 'no data, guessed' }
      }
    }
  }
}

function Get-Median([double[]]$Values) {
  $sorted = @($Values | Sort-Object)
  $n = $sorted.Count
  if ($n -eq 0) { return $null }
  if ($n % 2) { return $sorted[[int](($n - 1) / 2)] }
  return ($sorted[$n / 2 - 1] + $sorted[$n / 2]) / 2
}

# Seconds each Maestro tap took (command start to finish) in every maestro.log
# under $Dir. A healthy emulator taps in ~3 s; a degraded one never goes idle and
# every tap waits out UIAutomator's ~10 s idle timeout (#138).
# Maestro 2.12.1 logs a run of several flows through its console listener
# ('CliConsoleListener.onCommandStart: Tap on ... RUNNING'), but a single flow
# file (the preflight) through 'MaestroCommandRunner.runCommands$lambda$0: Tap on
# ... RUNNING': both count. The anchored end skips its 'Tap on ... metadata' lines.
$SlowTapSeconds = 8
function Get-TapSeconds([string]$Dir) {
  $times = @()
  foreach ($log in Get-ChildItem -Path $Dir -Recurse -Filter maestro.log -ErrorAction SilentlyContinue) {
    $start = $null
    foreach ($line in Get-Content -LiteralPath $log.FullName -Encoding utf8) {
      if ($line -match '^(\d\d:\d\d:\d\d\.\d+) .*(?:onCommandStart|runCommands\$lambda\$\d+): Tap on .* RUNNING$') {
        $start = [timespan]::Parse($Matches[1])
      } elseif ($start -and $line -match '^(\d\d:\d\d:\d\d\.\d+) .*(?:onCommandFinished|runCommands\$lambda\$\d+): Tap on .* (COMPLETED|FAILED)$') {
        $span = [timespan]::Parse($Matches[1]) - $start
        if ($span.TotalSeconds -lt 0) { $span += [timespan]::FromDays(1) }
        $times += $span.TotalSeconds
        $start = $null
      }
    }
  }
  return $times
}

# What the emulator and the host look like right now, into $Path: written when
# taps are slow, so the next slow emulator leaves evidence (#144: the cause is
# still unknown; host load, RAM and restarting Expo Go alone were ruled out).
function Save-EmulatorDiagnostics([string]$Serial, [string]$Path) {
  $lines = @("$(Get-Date -Format s) slow taps: emulator and host state")
  try {
    $os = Get-CimInstance Win32_OperatingSystem
    $cpu = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
    $qemu = @(Get-Process -Name 'qemu-system-*' -ErrorAction SilentlyContinue | ForEach-Object { "pid $($_.Id) started $($_.StartTime) WS $([int]($_.WorkingSet64 / 1MB)) MB" })
    $lines += "host: free RAM $([int]($os.FreePhysicalMemory / 1KB)) MB, CPU $cpu %, node processes $(@(Get-Process node -ErrorAction SilentlyContinue).Count), qemu $($qemu -join '; ')"
  } catch { $lines += "host: $($_.Exception.Message)" }
  $commands = [ordered]@{
    'uptime (s)' = @('cat', '/proc/uptime')
    'memory' = @('head', '-3', '/proc/meminfo')
    'top' = @('top', '-b', '-n', '1', '-m', '12')
    'Expo Go memory' = @('dumpsys', 'meminfo', 'host.exp.exponent')
  }
  foreach ($name in $commands.Keys) {
    try { $out = (Invoke-Adb -AdbArgs (@('-s', $Serial, 'shell') + $commands[$name]) -TimeoutSec 20).Output }
    catch { $out = $_.Exception.Message }
    $lines += "--- $name"
    $lines += $out
  }
  $lines | Out-File -Encoding utf8 $Path
}

# The game server's host name (EXPO_PUBLIC_SUPABASE_URL in .env), for the
# preflight's network check; $null without one.
function Get-GameServerHost {
  $envFile = Join-Path $ProjectRoot '.env'
  if (-not (Test-Path $envFile)) { return $null }
  $line = Get-Content $envFile | Where-Object { $_ -match '^\s*EXPO_PUBLIC_SUPABASE_URL\s*=' } | Select-Object -First 1
  if (-not $line) { return $null }
  $url = ($line -split '=', 2)[1].Trim().Trim('"', "'")
  try { return ([Uri]$url).Host } catch { return $null }
}

function Format-Duration([double]$Seconds) {
  $s = [int][math]::Round($Seconds)
  if ($s -lt 60) { return "$s s" }
  return ('{0} min {1} s' -f [math]::Floor($s / 60), ($s % 60))
}
