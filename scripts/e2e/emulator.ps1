# Boots the Android emulator (if none is running) and waits until Android has finished starting.
#   powershell -File scripts/e2e/emulator.ps1 [-Avd Pixel_10_Pro] [-Headless] [-ColdBoot]
#   Without -ColdBoot a running emulator is reused as it is.
#   -ColdBoot shuts a running emulator down first (adb emu kill, then waits for
#   qemu to exit), then boots it without the saved quick-boot snapshot. Use it when
#   the emulator is frozen, broken or slow (every Maestro tap ~10 s). It refuses
#   while a Maestro run uses the emulator, and stops without booting anything when
#   the running one won't shut down.
param(
  [string]$Avd = 'Pixel_10_Pro',
  [switch]$Headless,
  [switch]$ColdBoot
)
. "$PSScriptRoot\common.ps1"

# A closed Metro's tunnel hangs adb (#144): clear it before anything talks to adb.
Clear-StaleReverse

if ($ColdBoot) {
  Assert-NoMaestroRun
  try { $serial = Get-EmulatorSerial }
  catch { throw "Can't cold-boot: adb isn't answering, so the running emulator can't be shut down (nothing was started). $($_.Exception.Message)" }
} else {
  $serial = Get-EmulatorSerial
}

if ($serial -and $ColdBoot) {
  Write-Host 'Shutting down the running emulator for a cold boot...'
  # qemu is the emulator itself; 'emulator.exe' only launched it.
  $qemu = @(Get-Process -Name 'qemu-system-*' -ErrorAction SilentlyContinue)
  try { [void](Invoke-AdbChecked -AdbArgs @('-s', $serial, 'emu', 'kill') -TimeoutSec 20) }
  catch { throw "Couldn't shut down the running emulator, so no second one was started. $($_.Exception.Message)" }
  $deadline = (Get-Date).AddSeconds(60)
  foreach ($p in $qemu) {
    $left = [int][math]::Max(0, ($deadline - (Get-Date)).TotalMilliseconds)
    if (-not $p.WaitForExit($left)) {
      throw ("The emulator (qemu pid $($p.Id)) is still running 60 s after 'adb emu kill', so no second one was started. " +
        "Close its window (or end $($p.ProcessName) in Task Manager), then run this again.")
    }
  }
  # adb notices the device is gone a moment after qemu exits.
  while ((Get-EmulatorSerial) -and (Get-Date) -lt $deadline.AddSeconds(15)) { Start-Sleep -Seconds 1 }
  if (Get-EmulatorSerial) { throw "adb still lists $serial after 'adb emu kill', so no second emulator was started. Close the emulator window, then run this again." }
  Write-Host 'Emulator shut down.'
  $serial = $null
}

if (-not $serial) {
  $avds = & $Emulator -list-avds
  if ($avds -notcontains $Avd) { throw "No emulator named '$Avd'. Available: $($avds -join ', ')" }
  # Normal quick-boot: anything installed (e.g. an Expo Go upgrade) is kept between runs.
  $emuArgs = @('-avd', $Avd, '-no-boot-anim')
  if ($Headless) { $emuArgs += '-no-window' }
  if ($ColdBoot) { $emuArgs += '-no-snapshot-load' }
  Write-Host "Starting emulator $Avd..."
  Start-Process -FilePath $Emulator -ArgumentList $emuArgs -WindowStyle Minimized | Out-Null
}

# Each adb call gets at most the time left, so a device that stops answering
# can't stretch the deadline. A booting device may not answer 'getprop' for a
# while: that's "not booted yet". A stuck 'adb devices' (the server itself) is
# fatal at once: Get-EmulatorSerial throws.
$deadline = (Get-Date).AddMinutes(5)
$booted = $false
while ((Get-Date) -lt $deadline) {
  $serial = Get-EmulatorSerial
  if ($serial) {
    $left = [int][math]::Ceiling(($deadline - (Get-Date)).TotalSeconds)
    try {
      $flag = (Invoke-Adb -AdbArgs @('-s', $serial, 'shell', 'getprop', 'sys.boot_completed') -TimeoutSec ([math]::Max(1, [math]::Min(10, $left)))).Output
      if ($flag -eq '1') { $booted = $true; break }
    } catch { }
  }
  Start-Sleep -Seconds 2
}
if (-not $booted) { throw "Emulator did not finish booting within 5 minutes. If adb stopped answering: $AdbFixHint" }

$version = Invoke-AdbChecked -AdbArgs @('-s', $serial, 'shell', 'getprop', 'ro.build.version.release')
Write-Host "Emulator ready: $serial (Android $version)"
