# Boots the Android emulator (if none is running) and waits until Android has finished starting.
#   powershell -File scripts/e2e/emulator.ps1 [-Avd Pixel_10_Pro] [-Headless] [-ColdBoot]
#   -ColdBoot ignores the saved quick-boot snapshot (use it if the emulator starts frozen or broken).
param(
  [string]$Avd = 'Pixel_10_Pro',
  [switch]$Headless,
  [switch]$ColdBoot
)
. "$PSScriptRoot\common.ps1"

$serial = Get-EmulatorSerial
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
