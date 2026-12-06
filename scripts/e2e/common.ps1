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
      $sorted = @($times | Sort-Object)
      $n = $sorted.Count
      $median = if ($n % 2) { $sorted[[int](($n - 1) / 2)] } else { ($sorted[$n / 2 - 1] + $sorted[$n / 2]) / 2 }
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

function Format-Duration([double]$Seconds) {
  $s = [int][math]::Round($Seconds)
  if ($s -lt 60) { return "$s s" }
  return ('{0} min {1} s' -f [math]::Floor($s / 60), ($s % 60))
}
